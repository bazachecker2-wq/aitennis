import { GoogleGenAI, Type } from "@google/genai";
import { db } from "../firebase";
import { collection, addDoc, getDocs, query, where, Timestamp, orderBy, limit } from "firebase/firestore";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });

export interface PlayerStats {
  lastMatches: {
    opponent: string;
    result: string;
    score: string;
    date: string;
  }[];
  surfaceStats: {
    surface: string;
    winrate: string;
    titles?: number;
  };
  momentum: number; // 0-100 scale
  firstServePercentage?: number;
  doubleFaults?: number;
  unforcedErrors?: number;
}

export interface Match {
  id?: string;
  player1Name: string;
  player2Name: string;
  tournament: string;
  surface: "clay" | "grass" | "hard";
  date: string;
  status: "upcoming" | "live" | "completed";
  season?: string;
  result?: string;
  odds?: {
    p1: number;
    p2: number;
  };
  oddsHistory?: {
    p1: number[];
    p2: number[];
    timestamps: string[];
  };
  moneyFlow?: string;
  p1Stats?: PlayerStats;
  p2Stats?: PlayerStats;
  liveScore?: string;
  liveProbability?: number; // 0-100
  liveProbabilityHistory?: { p1: number, p2: number, time: string }[];
}

export interface Prediction {
  matchId: string;
  predictedWinner: string;
  confidence: number;
  reasoning: string;
  timestamp: string;
  marketSentiment?: string;
  bettingInsights?: string;
  aiRecommendation?: string;
  h2hAnalysis?: string;
  liveProbability?: number;
}

export interface ChatMessage {
  role: "user" | "model";
  text: string;
  timestamp: string;
}

export const ValidationUtils = {
  validateMatch(m: any): Match | null {
    if (!m || typeof m !== 'object') return null;
    
    // Required fields
    if (!m.player1Name || !m.player2Name || !m.tournament || !m.surface || !m.date || !m.status) {
      console.warn("Validation: Missing required match fields", m);
      return null;
    }

    // Type and range checks
    const validSurfaces = ["clay", "grass", "hard"];
    const validStatuses = ["upcoming", "live", "completed"];

    if (!validSurfaces.includes(m.surface)) m.surface = "hard"; // Default or skip? Let's default to hard if invalid
    if (!validStatuses.includes(m.status)) m.status = "upcoming";

    // Normalize odds
    if (m.odds) {
      if (typeof m.odds.p1 !== 'number' || m.odds.p1 <= 0) m.odds.p1 = 1.0;
      if (typeof m.odds.p2 !== 'number' || m.odds.p2 <= 0) m.odds.p2 = 1.0;
    }

    // Validate oddsHistory
    if (m.oddsHistory) {
      if (!Array.isArray(m.oddsHistory.p1)) m.oddsHistory.p1 = [];
      if (!Array.isArray(m.oddsHistory.p2)) m.oddsHistory.p2 = [];
      if (!Array.isArray(m.oddsHistory.timestamps)) m.oddsHistory.timestamps = [];
    }

    // Validate PlayerStats
    if (m.p1Stats) m.p1Stats = this.validatePlayerStats(m.p1Stats);
    if (m.p2Stats) m.p2Stats = this.validatePlayerStats(m.p2Stats);

    if (typeof m.liveProbability !== 'number') m.liveProbability = undefined;
    if (!Array.isArray(m.liveProbabilityHistory)) m.liveProbabilityHistory = [];

    return m as Match;
  },

  validatePlayerStats(s: any): PlayerStats | null {
    if (!s || typeof s !== 'object') return null;

    const stats: PlayerStats = {
      lastMatches: Array.isArray(s.lastMatches) ? s.lastMatches.filter((m: any) => m.opponent && m.result) : [],
      surfaceStats: s.surfaceStats && typeof s.surfaceStats === 'object' ? {
        surface: s.surfaceStats.surface || "unknown",
        winrate: s.surfaceStats.winrate || "0%",
        titles: typeof s.surfaceStats.titles === 'number' ? s.surfaceStats.titles : 0
      } : { surface: "unknown", winrate: "0%", titles: 0 },
      momentum: typeof s.momentum === 'number' ? Math.min(Math.max(s.momentum, 0), 100) : 50,
      firstServePercentage: typeof s.firstServePercentage === 'number' ? Math.min(Math.max(s.firstServePercentage, 0), 100) : undefined,
      doubleFaults: typeof s.doubleFaults === 'number' ? Math.max(s.doubleFaults, 0) : undefined,
      unforcedErrors: typeof s.unforcedErrors === 'number' ? Math.max(s.unforcedErrors, 0) : undefined
    };

    return stats;
  }
};

export const MemoryAgent = {
  async saveContext(key: string, data: any): Promise<void> {
    try {
      await addDoc(collection(db, "mcp_memory"), {
        key,
        data,
        timestamp: new Date().toISOString()
      });
    } catch (e) {
      console.error("MemoryAgent Save Error:", e);
    }
  },

  async getContext(key: string): Promise<any[]> {
    try {
      const q = query(collection(db, "mcp_memory"), where("key", "==", key), orderBy("timestamp", "desc"), limit(10));
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => doc.data().data);
    } catch (e) {
      console.error("MemoryAgent Get Error:", e);
      return [];
    }
  }
};

export const EvalAgent = {
  async learn(): Promise<string> {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
    const discrepancies = await MemoryAgent.getContext("discrepancy_log");
    
    if (discrepancies.length === 0) return "No new data for learning.";

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Analyze these recent prediction discrepancies in tennis matches: ${JSON.stringify(discrepancies)}.
      Identify patterns (e.g., overestimating favorites on clay, ignoring momentum shifts in live matches).
      Generate a set of "Learning Rules" for the PredictAgent to improve its future accuracy.
      Return JSON: { "rules": "string", "adjustments": ["string"] }.`,
      config: { responseMimeType: "application/json" }
    });

    try {
      const learningData = JSON.parse(response.text || "{}");
      await MemoryAgent.saveContext("learning_state", learningData);
      return `Self-Analysis Complete: ${learningData.rules}`;
    } catch (e) {
      console.error("Learning Error:", e);
      return "Learning failed.";
    }
  },

  async evaluatePredictions(matches: Match[], predictions: Record<string, Prediction>): Promise<{ matchId: string, correct: boolean, details: string, type: 'final' | 'live' }[]> {
    const results: { matchId: string, correct: boolean, details: string, type: 'final' | 'live' }[] = [];
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
    
    for (const match of matches) {
      if (!match.id || !predictions[match.id]) continue;
      const prediction = predictions[match.id];

      if (match.status === 'completed') {
        const actualWinner = match.result; 
        if (!actualWinner) continue;

        const isCorrect = actualWinner.toLowerCase().includes(prediction.predictedWinner.toLowerCase());
        const details = `[Final] ${match.player1Name} vs ${match.player2Name}. Pred: ${prediction.predictedWinner}. Actual: ${actualWinner}.`;
        
        results.push({
          matchId: match.id,
          correct: isCorrect,
          details,
          type: 'final'
        });

        // Log final discrepancy to memory if incorrect
        if (!isCorrect) {
          await MemoryAgent.saveContext("discrepancy_log", {
            type: "final_miss",
            matchId: match.id,
            players: `${match.player1Name} vs ${match.player2Name}`,
            predicted: prediction.predictedWinner,
            actual: actualWinner,
            reasoning: prediction.reasoning,
            timestamp: new Date().toISOString()
          });
        }
      } else if (match.status === 'live' && match.liveScore) {
        // Live Self-Check: Compare current score with prediction
        try {
          const evalResponse = await ai.models.generateContent({
            model: "gemini-3-flash-preview",
            contents: `Evaluate if the current live score of a tennis match contradicts the prediction.
            Match: ${match.player1Name} vs ${match.player2Name}.
            Predicted Winner: ${prediction.predictedWinner}.
            Current Score: ${match.liveScore}.
            Is there a significant discrepancy? (e.g., predicted winner is losing a set or multiple games).
            Return JSON: { "discrepancy": boolean, "reason": "string" }.`,
            config: { responseMimeType: "application/json" }
          });

          const evalData = JSON.parse(evalResponse.text || "{}");
          if (evalData.discrepancy) {
            await MemoryAgent.saveContext("discrepancy_log", {
              type: "live_discrepancy",
              matchId: match.id,
              players: `${match.player1Name} vs ${match.player2Name}`,
              predicted: prediction.predictedWinner,
              currentScore: match.liveScore,
              reason: evalData.reason,
              timestamp: new Date().toISOString()
            });
            results.push({ 
              matchId: match.id, 
              correct: false, 
              details: `[Live Alert] ${match.player1Name} vs ${match.player2Name}: ${evalData.reason}`,
              type: 'live'
            });
          } else {
            results.push({
              matchId: match.id,
              correct: true,
              details: `[Live OK] ${match.player1Name} vs ${match.player2Name}: Prediction holds.`,
              type: 'live'
            });
          }
        } catch (e) {
          console.error("EvalAgent Live Check Error:", e);
        }
      }
    }
    return results;
  }
};

export const ChatAgent = {
  async chat(message: string, history: ChatMessage[], context: any): Promise<string> {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: [
        { role: "user", parts: [{ text: `You are Predictor.AI Chat Assistant. You have access to current tennis matches and predictions: ${JSON.stringify(context)}. 
        Answer user questions about matches, odds, and predictions. Be concise and helpful. Use RU/EN bilingual output where appropriate.` }] },
        ...history.map(h => ({ role: h.role, parts: [{ text: h.text }] })),
        { role: "user", parts: [{ text: message }] }
      ]
    });
    return response.text || "I'm sorry, I couldn't process that.";
  }
};

export const DataAgent = {
  async fetchUpcomingMatches(): Promise<Match[]> {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Find a list of current (live), upcoming (today and tomorrow), and RECENTLY COMPLETED (last 24h) tennis matches (ATP, WTA, Challenger).
      PRIORITIZE LIVE MATCHES and their CURRENT SCORES.
      For each match, MANDATORY find:
      1. Current odds and LIVE odds movement from major bookmakers (Bet365, Pinnacle).
      2. Money flow and betting volume information.
      3. Precise tournament name and surface.
      4. FOR EACH PLAYER: Last 5 match results (opponent, score, result) and their career stats on the current surface (${new Date().toISOString()}).
      5. FOR EACH PLAYER: A "momentum" score from 0 to 100 based on their last 3 matches.
      6. FOR EACH PLAYER: Detailed match statistics including first serve percentage, double faults, and unforced errors (for live matches use current stats, for completed/upcoming use recent averages).
      7. If the match is LIVE, include the current score (e.g., "6-4, 3-2").
      8. If the match is COMPLETED, include the final result/winner.
      9. Provide player names in both English and Russian if possible (e.g. "Novak Djokovic / Новак Джокович").
      Return data in JSON format as a list of objects. Use English for technical terms.`,
      config: {
        tools: [{ googleSearch: {} }],
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              player1Name: { type: Type.STRING },
              player2Name: { type: Type.STRING },
              tournament: { type: Type.STRING },
              surface: { type: Type.STRING, enum: ["clay", "grass", "hard"] },
              date: { type: Type.STRING },
              season: { type: Type.STRING },
              status: { type: Type.STRING, enum: ["upcoming", "live", "completed"] },
              liveScore: { type: Type.STRING },
              odds: {
                type: Type.OBJECT,
                properties: {
                  p1: { type: Type.NUMBER },
                  p2: { type: Type.NUMBER }
                }
              },
              oddsHistory: {
                type: Type.OBJECT,
                properties: {
                  p1: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  p2: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  timestamps: { type: Type.ARRAY, items: { type: Type.STRING } }
                }
              },
              moneyFlow: { type: Type.STRING },
              p1Stats: {
                type: Type.OBJECT,
                properties: {
                  lastMatches: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        opponent: { type: Type.STRING },
                        result: { type: Type.STRING },
                        score: { type: Type.STRING },
                        date: { type: Type.STRING }
                      }
                    }
                  },
                  surfaceStats: {
                    type: Type.OBJECT,
                    properties: {
                      surface: { type: Type.STRING },
                      winrate: { type: Type.STRING },
                      titles: { type: Type.NUMBER }
                    }
                  },
                  momentum: { type: Type.NUMBER },
                  firstServePercentage: { type: Type.NUMBER },
                  doubleFaults: { type: Type.NUMBER },
                  unforcedErrors: { type: Type.NUMBER }
                }
              },
              p2Stats: {
                type: Type.OBJECT,
                properties: {
                  lastMatches: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        opponent: { type: Type.STRING },
                        result: { type: Type.STRING },
                        score: { type: Type.STRING },
                        date: { type: Type.STRING }
                      }
                    }
                  },
                  surfaceStats: {
                    type: Type.OBJECT,
                    properties: {
                      surface: { type: Type.STRING },
                      winrate: { type: Type.STRING },
                      titles: { type: Type.NUMBER }
                    }
                  },
                  momentum: { type: Type.NUMBER },
                  firstServePercentage: { type: Type.NUMBER },
                  doubleFaults: { type: Type.NUMBER },
                  unforcedErrors: { type: Type.NUMBER }
                }
              }
            },
            required: ["player1Name", "player2Name", "tournament", "surface", "date", "status"]
          }
        }
      }
    });

    try {
      if (!response.text) throw new Error("Empty response from DataAgent");
      const rawMatches = JSON.parse(response.text);
      if (!Array.isArray(rawMatches)) throw new Error("DataAgent response is not an array");
      
      return rawMatches
        .map(m => ValidationUtils.validateMatch(m))
        .filter((m): m is Match => m !== null);
    } catch (e) {
      console.error("Ошибка парсинга DataAgent:", e);
      return [];
    }
  },

  async fetchHistoricalMatches(playerName: string): Promise<Match[]> {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Find historical match data for tennis player ${playerName} from past seasons (2023, 2024, 2025).
      Focus on major tournaments (Grand Slams, Masters 1000).
      For each match, find: tournament, surface, date, season, opponent, final result, and detailed player statistics if available (first serve percentage, double faults, unforced errors).
      Return data in JSON format as a list of objects. Use English for names and technical terms.`,
      config: {
        tools: [{ googleSearch: {} }],
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              player1Name: { type: Type.STRING },
              player2Name: { type: Type.STRING },
              tournament: { type: Type.STRING },
              surface: { type: Type.STRING, enum: ["clay", "grass", "hard"] },
              date: { type: Type.STRING },
              season: { type: Type.STRING },
              status: { type: Type.STRING, enum: ["completed"] },
              result: { type: Type.STRING },
              p1Stats: {
                type: Type.OBJECT,
                properties: {
                  firstServePercentage: { type: Type.NUMBER },
                  doubleFaults: { type: Type.NUMBER },
                  unforcedErrors: { type: Type.NUMBER }
                }
              },
              p2Stats: {
                type: Type.OBJECT,
                properties: {
                  firstServePercentage: { type: Type.NUMBER },
                  doubleFaults: { type: Type.NUMBER },
                  unforcedErrors: { type: Type.NUMBER }
                }
              }
            },
            required: ["player1Name", "player2Name", "tournament", "surface", "date", "status", "result", "season"]
          }
        }
      }
    });

    try {
      if (!response.text) throw new Error("Empty response from DataAgent Historical");
      const rawMatches = JSON.parse(response.text);
      if (!Array.isArray(rawMatches)) throw new Error("DataAgent Historical response is not an array");

      return rawMatches
        .map(m => ValidationUtils.validateMatch(m))
        .filter((m): m is Match => m !== null);
    } catch (e) {
      console.error("Ошибка парсинга DataAgent Historical:", e);
      return [];
    }
  }
};

export const InfoAgent = {
  async getPlayerContext(playerName: string, surface: string): Promise<string> {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
    
    // Query Firestore for historical matches
    let historicalData = "";
    try {
      const q1 = query(collection(db, "matches"), where("player1Name", "==", playerName), where("status", "==", "completed"), limit(10));
      const q2 = query(collection(db, "matches"), where("player2Name", "==", playerName), where("status", "==", "completed"), limit(10));
      
      const [s1, s2] = await Promise.all([getDocs(q1), getDocs(q2)]);
      const matches = [...s1.docs, ...s2.docs].map(doc => doc.data() as Match);
      
      if (matches.length > 0) {
        historicalData = `Historical matches found in database: ${JSON.stringify(matches.map(m => ({
          opponent: m.player1Name === playerName ? m.player2Name : m.player1Name,
          result: m.result,
          surface: m.surface,
          tournament: m.tournament,
          season: m.season
        })))}\n`;
      }
    } catch (e) {
      console.error("Error fetching historical matches from Firestore:", e);
    }

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Используя имеющиеся исторические данные: ${historicalData || "нет данных в БД"}.
      Предоставь подробную сводку о текущей форме теннисиста ${playerName}, истории личных встреч (H2H), результатах на покрытии ${surface} и любых новостях о травмах за последние 48 часов. 
      Учитывай данные из прошлых сезонов (2023-2025) для более глубокого анализа. Отвечай на русском языке.`,
      config: {
        tools: [{ googleSearch: {} }]
      }
    });
    
    const text = response.text?.trim() || "Нет данных";
    if (text.length < 10 && text !== "Нет данных") {
      console.warn("InfoAgent: Response too short, might be invalid", text);
    }
    return text;
  }
};

export const PredictAgent = {
  async predictMatch(match: Match, player1Context: string, player2Context: string): Promise<Prediction> {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
    
    // MCP Memory: Get previous trends and discrepancies
    const p1History = await MemoryAgent.getContext(match.player1Name);
    const p2History = await MemoryAgent.getContext(match.player2Name);
    const allDiscrepancies = await MemoryAgent.getContext("discrepancy_log");
    const learningState = await MemoryAgent.getContext("learning_state");
    const matchDiscrepancies = allDiscrepancies.filter((d: any) => d.matchId === match.id);

    // Self-Correction Step: First, analyze the raw data and context
    const analysisResponse = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Analyze this tennis match: ${match.player1Name} vs ${match.player2Name}.
      Surface: ${match.surface}.
      Live Score: ${match.liveScore || "N/A"}.
      Odds History (Fluctuations): ${JSON.stringify(match.oddsHistory || "N/A")}.
      Player 1 Stats: ${JSON.stringify(match.p1Stats)}.
      Player 2 Stats: ${JSON.stringify(match.p2Stats)}.
      Player 1 Memory Trends: ${JSON.stringify(p1History)}.
      Player 2 Memory Trends: ${JSON.stringify(p2History)}.
      Previous Discrepancies for this match: ${JSON.stringify(matchDiscrepancies)}.
      Global Learning Rules: ${JSON.stringify(learningState[0] || {})}.
      Context: ${player1Context} | ${player2Context}.
      Identify potential biases or missing information. Focus on surface specialty and recent momentum.
      If there was a live discrepancy, explain why the previous prediction might be failing and adjust.`,
    });

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: `Based on the following analysis: ${analysisResponse.text}
      And the match data: ${JSON.stringify(match)}
      You are a Professional Tennis Betting Expert. 
      Provide a final prediction and a high-value betting strategy. 
      Analyze:
      1. Market Sentiment: Is the public overreacting to a recent set? Is there a "trap" line?
      2. Money Flow: Are sharp bettors moving the line? Is there significant volume on one side?
      3. Tactical Matchup: How do their styles clash on this specific surface?
      4. Head-to-Head (H2H): Analyze their past encounters, specifically on the current surface (${match.surface}).
      
      Recommend:
      - A specific event (e.g. Winner, Handicap, Over/Under Games, Set Betting).
      - A specific bet with a clear explanation of WHY it's high value.
      
      Return JSON with: 
      - predictedWinner: Name of player (as in match data)
      - confidence: 0-1
      - reasoning: Expert tactical breakdown (RU/EN bilingual)
      - marketSentiment: Market psychology analysis (RU/EN bilingual)
      - bettingInsights: Deep dive into money flow and odds movement (RU/EN bilingual)
      - aiRecommendation: Clear, actionable bet recommendation (RU/EN bilingual)
      - h2hAnalysis: Detailed H2H breakdown including surface-specific performance (RU/EN bilingual)
      - liveProbability: Current win probability for the predicted winner (0-100)`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            predictedWinner: { type: Type.STRING },
            confidence: { type: Type.NUMBER },
            reasoning: { type: Type.STRING },
            marketSentiment: { type: Type.STRING },
            bettingInsights: { type: Type.STRING },
            aiRecommendation: { type: Type.STRING },
            h2hAnalysis: { type: Type.STRING },
            liveProbability: { type: Type.NUMBER }
          },
          required: ["predictedWinner", "confidence", "reasoning", "marketSentiment", "bettingInsights", "aiRecommendation", "h2hAnalysis", "liveProbability"]
        }
      }
    });

    try {
      if (!response.text) throw new Error("Empty response from PredictAgent");
      const result = JSON.parse(response.text);
      
      // Basic validation for PredictAgent
      if (typeof result.confidence === 'number') {
        result.confidence = Math.min(Math.max(result.confidence, 0), 1);
      } else {
        result.confidence = 0.5;
      }

      if (!result.predictedWinner) {
        result.predictedWinner = "Unknown";
      }
      
      // Save to MCP Memory for future reference
      await MemoryAgent.saveContext(match.player1Name, { trend: result.predictedWinner === match.player1Name ? "favored" : "underdog", confidence: result.confidence });
      await MemoryAgent.saveContext(match.player2Name, { trend: result.predictedWinner === match.player2Name ? "favored" : "underdog", confidence: result.confidence });

      return {
        ...result,
        matchId: match.id || "unknown",
        timestamp: new Date().toISOString()
      };
    } catch (e) {
      console.error("Ошибка парсинга PredictAgent:", e);
      throw e;
    }
  }
};
