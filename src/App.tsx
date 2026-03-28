import { useState, useEffect } from "react";
import { db, auth } from "./firebase";
import { signInWithPopup, GoogleAuthProvider, onAuthStateChanged, User as FirebaseUser } from "firebase/auth";
import { collection, addDoc, onSnapshot, query, orderBy, limit, doc, getDocFromServer, where, getDocs, updateDoc } from "firebase/firestore";
import { DataAgent, InfoAgent, PredictAgent, ChatAgent, EvalAgent, Match, Prediction, ChatMessage } from "./agents/AgentSystem";
import { TennisCourtVisualizer } from "./components/TennisCourtVisualizer";
import { Trophy, Activity, Brain, Search, RefreshCw, Calendar, MapPin, CheckCircle2, AlertCircle, MessageSquare, Send, User, Users, Zap, Target, TrendingUp, TrendingDown, Minus } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { Toaster, toast } from "sonner";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';

// Спецификация обработки ошибок для операций Firestore
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Ошибка Firestore: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

const OddsTrendChart = ({ match }: { match: Match }) => {
  if (!match.oddsHistory || !match.oddsHistory.p1.length) {
    return (
      <div className="h-40 flex items-center justify-center bg-zinc-900/30 rounded-2xl border border-dashed border-zinc-800 text-zinc-600 text-[10px] uppercase tracking-widest">
        No odds history available
      </div>
    );
  }

  const data = match.oddsHistory.timestamps.map((t, i) => ({
    time: new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    p1: match.oddsHistory!.p1[i],
    p2: match.oddsHistory!.p2[i],
  }));

  return (
    <div className="h-48 w-full bg-zinc-900/30 p-4 rounded-2xl border border-zinc-800">
      <div className="flex items-center justify-between mb-4">
        <h5 className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 flex items-center gap-2">
          <Activity className="w-3 h-3 text-orange-500" />
          Live Odds Fluctuations
        </h5>
        <div className="flex gap-4">
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-orange-500" />
            <span className="text-[9px] text-zinc-400 uppercase font-bold">{match.player1Name.split(' ').pop()}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-blue-500" />
            <span className="text-[9px] text-zinc-400 uppercase font-bold">{match.player2Name.split(' ').pop()}</span>
          </div>
        </div>
      </div>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
          <XAxis 
            dataKey="time" 
            stroke="#52525b" 
            fontSize={8} 
            tickLine={false} 
            axisLine={false}
          />
          <YAxis 
            stroke="#52525b" 
            fontSize={8} 
            tickLine={false} 
            axisLine={false}
            domain={['auto', 'auto']}
          />
          <Tooltip 
            contentStyle={{ backgroundColor: '#18181b', border: '1px solid #27272a', borderRadius: '8px', fontSize: '10px' }}
            itemStyle={{ fontSize: '10px', fontWeight: 'bold' }}
          />
          <Line 
            type="monotone" 
            dataKey="p1" 
            stroke="#f97316" 
            strokeWidth={2} 
            dot={{ r: 2, fill: '#f97316' }} 
            activeDot={{ r: 4 }}
            animationDuration={1000}
          />
          <Line 
            type="monotone" 
            dataKey="p2" 
            stroke="#3b82f6" 
            strokeWidth={2} 
            dot={{ r: 2, fill: '#3b82f6' }} 
            activeDot={{ r: 4 }}
            animationDuration={1000}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
};

const ProbabilityTrendChart = ({ match }: { match: Match }) => {
  if (!match.liveProbabilityHistory || !match.liveProbabilityHistory.length) {
    return (
      <div className="h-40 flex items-center justify-center bg-zinc-900/30 rounded-2xl border border-dashed border-zinc-800 text-zinc-600 text-[10px] uppercase tracking-widest">
        No probability history available
      </div>
    );
  }

  const data = match.liveProbabilityHistory.map((h) => ({
    time: h.time,
    p1: h.p1,
    p2: h.p2,
  }));

  return (
    <div className="h-48 w-full bg-zinc-900/30 p-4 rounded-2xl border border-zinc-800">
      <div className="flex items-center justify-between mb-4">
        <h5 className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 flex items-center gap-2">
          <Target className="w-3 h-3 text-orange-500" />
          AI Win Probability Trend
        </h5>
        <div className="flex gap-4">
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-orange-500" />
            <span className="text-[9px] text-zinc-400 uppercase font-bold">{match.player1Name.split(' ').pop()}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-blue-500" />
            <span className="text-[9px] text-zinc-400 uppercase font-bold">{match.player2Name.split(' ').pop()}</span>
          </div>
        </div>
      </div>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
          <XAxis 
            dataKey="time" 
            stroke="#52525b" 
            fontSize={8} 
            tickLine={false} 
            axisLine={false}
          />
          <YAxis 
            stroke="#52525b" 
            fontSize={8} 
            tickLine={false} 
            axisLine={false}
            domain={[0, 100]}
          />
          <Tooltip 
            contentStyle={{ backgroundColor: '#18181b', border: '1px solid #27272a', borderRadius: '8px', fontSize: '10px' }}
            itemStyle={{ fontSize: '10px', fontWeight: 'bold' }}
          />
          <Line 
            type="monotone" 
            dataKey="p1" 
            stroke="#f97316" 
            strokeWidth={2} 
            dot={{ r: 2, fill: '#f97316' }} 
            activeDot={{ r: 4 }}
            animationDuration={1000}
          />
          <Line 
            type="monotone" 
            dataKey="p2" 
            stroke="#3b82f6" 
            strokeWidth={2} 
            dot={{ r: 2, fill: '#3b82f6' }} 
            activeDot={{ r: 4 }}
            animationDuration={1000}
          />
          <ReferenceLine y={50} stroke="#52525b" strokeDasharray="3 3" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
};

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [matches, setMatches] = useState<Match[]>([]);
  const [predictions, setPredictions] = useState<Record<string, Prediction>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoMode, setAutoMode] = useState(true);
  const [lastRun, setLastRun] = useState<Date | null>(null);
  const [nextRun, setNextRun] = useState<number>(15 * 60);
  const [logs, setLogs] = useState<{msg: string, time: string}[]>([]);
  const [agentMessages, setAgentMessages] = useState<{agent: string, text: string, time: string, type: 'thought' | 'action'}[]>([]);
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [evalResults, setEvalResults] = useState<{ matchId: string, correct: boolean, details: string, type: 'final' | 'live' }[]>([]);
  const [fetchedHistorical, setFetchedHistorical] = useState<Set<string>>(new Set());

  const addLog = (msg: string) => {
    setLogs(prev => [{ msg, time: new Date().toLocaleTimeString() }, ...prev].slice(0, 10));
  };

  const addAgentMessage = (agent: string, text: string, type: 'thought' | 'action' = 'action') => {
    setAgentMessages(prev => [{ agent, text, time: new Date().toLocaleTimeString(), type }, ...prev].slice(0, 20));
  };

  // Authentication listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setIsAuthReady(true);
      if (u) {
        addLog(`Авторизован как: ${u.email}`);
      } else {
        addLog("Ожидание авторизации...");
      }
    });
    return () => unsubscribe();
  }, []);

  const handleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Login error:", error);
      toast.error("Ошибка входа: " + (error instanceof Error ? error.message : String(error)));
    }
  };

  // Проверка соединения с Firestore
  useEffect(() => {
    if (!user) return;
    const testConnection = async () => {
      const path = 'test/connection';
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
        addLog("Соединение с базой данных установлено");
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Пожалуйста, проверьте конфигурацию Firebase.");
          setError("Ошибка подключения к Firebase. Проверьте настройки.");
        } else {
          handleFirestoreError(error, OperationType.GET, path);
        }
      }
    };
    testConnection();
  }, []);

  useEffect(() => {
    if (!user) return;
    const matchesQuery = query(collection(db, "matches"), orderBy("date", "desc"), limit(20));
    const unsubscribeMatches = onSnapshot(matchesQuery, (snapshot) => {
      const m = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Match));
      setMatches(m);
    }, (err) => handleFirestoreError(err, OperationType.LIST, "matches"));

    const predictionsQuery = query(collection(db, "predictions"), limit(50));
    const unsubscribePredictions = onSnapshot(predictionsQuery, (snapshot) => {
      const p: Record<string, Prediction> = {};
      snapshot.docs.forEach(doc => {
        const data = doc.data() as Prediction;
        p[data.matchId] = data;
      });
      setPredictions(p);
    }, (err) => handleFirestoreError(err, OperationType.LIST, "predictions"));

    return () => {
      unsubscribeMatches();
      unsubscribePredictions();
    };
  }, [user]);

  // Таймер следующего запуска
  useEffect(() => {
    if (!autoMode || loading || !user) return;
    
    const timer = setInterval(() => {
      setNextRun(prev => {
        if (prev <= 1) {
          runSystem();
          return 15 * 60;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [autoMode, loading]);

  const runSystem = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    addLog("Запуск цикла анализа...");
    addAgentMessage("System", "Инициализация автономного цикла анализа...", "action");
    try {
      // 1. Data Agent: Получение матчей с коэффициентами
      addLog("Data Agent: Поиск актуальных матчей и коэффициентов...");
      addAgentMessage("Data Agent", "Начинаю поиск актуальных матчей ATP/WTA и Challenger через Google Search...", "thought");
      const upcoming = await DataAgent.fetchUpcomingMatches();
      addLog(`Найдено ${upcoming.length} матчей`);
      addAgentMessage("Data Agent", `Поиск завершен. Найдено ${upcoming.length} потенциальных событий для анализа.`, "action");
      
      for (const match of upcoming) {
        // Проверяем, есть ли уже такой матч (по именам и дате)
        const existing = matches.find(m => 
          m.player1Name === match.player1Name && 
          m.player2Name === match.player2Name &&
          m.date.split('T')[0] === match.date.split('T')[0]
        );

        // Re-prediction logic for LIVE matches
        const needsUpdate = existing && existing.status === 'live' && existing.liveScore !== match.liveScore;
        
        if (existing && predictions[existing.id!] && !needsUpdate) {
          continue;
        }

        if (needsUpdate) {
          toast.info(`Live Update: ${match.player1Name} vs ${match.player2Name}. Score changed to ${match.liveScore}. Re-analyzing...`);
          addLog(`Обновление счета: ${match.player1Name} vs ${match.player2Name} (${match.liveScore})`);
        } else {
          addLog(`Обработка: ${match.player1Name} vs ${match.player2Name}...`);
        }

        addAgentMessage("System", `Начинаю глубокий анализ матча: ${match.player1Name} vs ${match.player2Name}`, "action");
        
        // 1.5 Data Agent: Fetch Historical Data if not already done
        const playersToFetch = [match.player1Name, match.player2Name].filter(p => !fetchedHistorical.has(p));
        for (const player of playersToFetch) {
          addLog(`Data Agent: Сбор истории для ${player}...`);
          addAgentMessage("Data Agent", `Ищу исторические данные (2023-2025) для ${player}...`, "thought");
          const historical = await DataAgent.fetchHistoricalMatches(player);
          for (const hMatch of historical) {
            try {
              // Check if historical match already exists to avoid duplicates
              const q = query(collection(db, "matches"), 
                where("player1Name", "==", hMatch.player1Name), 
                where("player2Name", "==", hMatch.player2Name),
                where("date", "==", hMatch.date)
              );
              const existingH = await getDocs(q);
              if (existingH.empty) {
                await addDoc(collection(db, "matches"), hMatch);
              }
            } catch (err) {
              console.error(`Error saving historical match for ${player}:`, err);
            }
          }
          setFetchedHistorical(prev => new Set(prev).add(player));
        }

        // 2. Info Agent: Глубокий поиск контекста
        addLog(`Info Agent: Сбор данных по игрокам...`);
        addAgentMessage("Info Agent", `Собираю контекст для ${match.player1Name} и ${match.player2Name}: форма, H2H, травмы...`, "thought");
        const p1Context = await InfoAgent.getPlayerContext(match.player1Name, match.surface);
        const p2Context = await InfoAgent.getPlayerContext(match.player2Name, match.surface);
        addAgentMessage("Info Agent", "Контекст собран. Передаю данные Predict Agent.", "action");

        // 3. Predict Agent: Формирование прогноза
        addLog(`Predict Agent: Формирование прогноза...`);
        addAgentMessage("Predict Agent", `Анализирую коэффициенты (${match.odds?.p1} vs ${match.odds?.p2}) и денежные потоки...`, "thought");
        const matchForPrediction = { ...match, id: existing?.id };
        const prediction = await PredictAgent.predictMatch(matchForPrediction, p1Context, p2Context);
        addAgentMessage("Predict Agent", `Прогноз сформирован: ${prediction.predictedWinner}. Уверенность: ${(prediction.confidence * 100).toFixed(0)}%`, "action");

        let matchRef;
        try {
          if (existing) {
            // Update existing match
            matchRef = { id: existing.id };
            const newProb = prediction.liveProbability || 50;
            const history = existing.liveProbabilityHistory || [];
            const isP1Winner = prediction.predictedWinner === existing.player1Name;
            
            const updatedHistory = [
              ...history,
              { 
                p1: isP1Winner ? newProb : 100 - newProb, 
                p2: isP1Winner ? 100 - newProb : newProb, 
                time: new Date().toLocaleTimeString() 
              }
            ].slice(-10);

            await updateDoc(doc(db, "matches", existing.id!), {
              liveScore: match.liveScore,
              status: match.status,
              result: match.result,
              odds: match.odds,
              moneyFlow: match.moneyFlow,
              p1Stats: match.p1Stats,
              p2Stats: match.p2Stats,
              liveProbability: newProb,
              liveProbabilityHistory: updatedHistory
            });
          } else {
            const newProb = prediction.liveProbability || 50;
            const isP1Winner = prediction.predictedWinner === match.player1Name;
            const initialHistory = [{ 
              p1: isP1Winner ? newProb : 100 - newProb, 
              p2: isP1Winner ? 100 - newProb : newProb, 
              time: new Date().toLocaleTimeString() 
            }];

            matchRef = await addDoc(collection(db, "matches"), {
              ...match,
              liveProbability: newProb,
              liveProbabilityHistory: initialHistory
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, "matches");
          throw err;
        }
        
        try {
          await addDoc(collection(db, "predictions"), {
            ...prediction,
            matchId: matchRef.id
          });
          if (needsUpdate) {
            toast.success(`New Prediction for ${match.player1Name} vs ${match.player2Name}: ${prediction.predictedWinner}`);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, "predictions");
          throw err;
        }
        addLog(`Прогноз готов: ${prediction.predictedWinner} (${(prediction.confidence * 100).toFixed(0)}%)`);
      }

      // 4. Eval Agent: Сравнение прогнозов с результатами
      addLog("Eval Agent: Оценка точности прогнозов...");
      addAgentMessage("Eval Agent", "Сравниваю завершенные матчи с прогнозами для оценки точности...", "thought");
      const evals = await EvalAgent.evaluatePredictions(upcoming, predictions);
      setEvalResults(evals);
      
      const correctCount = evals.filter(e => e.correct).length;
      const totalEvaled = evals.length;
      if (totalEvaled > 0) {
        addAgentMessage("Eval Agent", `Оценка завершена. Точность: ${((correctCount / totalEvaled) * 100).toFixed(1)}% (${correctCount}/${totalEvaled})`, "action");
        if (correctCount < totalEvaled) {
          toast.warning(`Eval Agent: Найдено ${totalEvaled - correctCount} расхождений в прогнозах. Данные сохранены в MCP память.`);
        }
      }

      // 5. Eval Agent: Final Learning Step
      addAgentMessage("Eval Agent", "Запуск процесса самообучения на основе последних данных...", "thought");
      const learningReport = await EvalAgent.learn();
      addAgentMessage("Eval Agent", learningReport, "action");
      toast.success("Система самообучилась на основе последних результатов!");

      setLastRun(new Date());
      setNextRun(15 * 60);
      addLog("Цикл успешно завершен");
      addAgentMessage("System", "Автономный цикл успешно завершен. Перехожу в режим ожидания.", "action");
    } catch (err) {
      console.error("Ошибка системы:", err);
      setError("Автономный запуск не удался.");
      addLog("ОШИБКА: Цикл прерван");
      addAgentMessage("System", "КРИТИЧЕСКАЯ ОШИБКА: Цикл прерван. Проверьте логи.", "action");
    } finally {
      setLoading(false);
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const handleSendMessage = async () => {
    if (!chatInput.trim() || isChatLoading) return;
    const userMsg: ChatMessage = { role: "user", text: chatInput, timestamp: new Date().toISOString() };
    setChatHistory(prev => [...prev, userMsg]);
    setChatInput("");
    setIsChatLoading(true);

    try {
      const response = await ChatAgent.chat(chatInput, chatHistory, { matches, predictions });
      const modelMsg: ChatMessage = { role: "model", text: response, timestamp: new Date().toISOString() };
      setChatHistory(prev => [...prev, modelMsg]);
    } catch (e) {
      toast.error("Chat Error: Could not get response.");
    } finally {
      setIsChatLoading(false);
    }
  };

  if (!isAuthReady) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Brain className="w-12 h-12 text-orange-500 animate-pulse" />
          <p className="text-zinc-500 font-mono text-xs uppercase tracking-widest">Инициализация Predictor.AI...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-3xl p-8 text-center space-y-8 shadow-2xl">
          <div className="space-y-4">
            <div className="w-20 h-20 bg-orange-500/10 rounded-full flex items-center justify-center mx-auto border border-orange-500/20">
              <Trophy className="w-10 h-10 text-orange-500" />
            </div>
            <h1 className="text-2xl font-black uppercase tracking-tighter text-white">Predictor.AI</h1>
            <p className="text-zinc-500 text-sm leading-relaxed">
              Автономная система анализа теннисных матчей. Пожалуйста, авторизуйтесь для доступа к прогнозам и мониторингу в реальном времени.
            </p>
          </div>
          
          <button 
            onClick={handleLogin}
            className="w-full py-4 bg-orange-500 hover:bg-orange-600 text-black font-black uppercase tracking-widest rounded-2xl transition-all flex items-center justify-center gap-3 group"
          >
            <User className="w-5 h-5 group-hover:scale-110 transition-transform" />
            Войти через Google
          </button>
          
          <div className="pt-4 border-t border-zinc-800">
            <p className="text-[10px] text-zinc-600 uppercase font-bold tracking-widest">
              Powered by Gemini 3 Flash & Firebase
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0d2114] text-white font-sans selection:bg-orange-500/30 overflow-x-hidden relative">
      {/* Tennis Court Background Pattern */}
      <div className="fixed inset-0 pointer-events-none opacity-[0.03] z-0">
        <div className="absolute inset-0 border-[40px] border-white m-12" />
        <div className="absolute inset-y-0 left-1/2 w-2 bg-white" />
        <div className="absolute inset-x-0 top-1/2 h-1 bg-white" />
      </div>

      <Toaster position="top-right" theme="dark" richColors />
      {/* Header */}
      <header className="border-b border-white/5 bg-[#0d2114]/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Brain className="w-8 h-8 text-orange-500" />
            <div className="flex flex-col">
              <span className="font-bold text-xl tracking-tight uppercase leading-none">Predictor.AI</span>
              <span className="text-[10px] text-orange-500 font-mono uppercase tracking-widest">Autonomous Bot</span>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-zinc-900 rounded-full border border-zinc-800">
              <div className={`w-2 h-2 rounded-full ${autoMode ? 'bg-green-500 animate-pulse' : 'bg-zinc-700'}`} />
              <span className="text-xs font-mono uppercase text-zinc-400">Авто-режим</span>
              <button 
                onClick={() => setAutoMode(!autoMode)}
                className={`w-8 h-4 rounded-full relative transition-colors ${autoMode ? 'bg-orange-500' : 'bg-zinc-700'}`}
              >
                <div className={`absolute top-0.5 w-3 h-3 bg-white rounded-full transition-all ${autoMode ? 'left-4.5' : 'left-0.5'}`} />
              </button>
            </div>
            <button
              onClick={runSystem}
              disabled={loading}
              className={`px-4 py-2 rounded-lg font-medium flex items-center gap-2 transition-all ${
                loading 
                ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed' 
                : 'bg-orange-500 hover:bg-orange-600 text-white shadow-lg shadow-orange-500/20'
              }`}
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Activity className="w-4 h-4" />}
              {loading ? 'Анализ...' : 'Обновить'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        {error && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="mb-8 p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-400"
          >
            <AlertCircle className="w-5 h-5" />
            <p>{error}</p>
          </motion.div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Feed */}
          <div className="lg:col-span-2 space-y-6">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-2xl font-bold flex items-center gap-2">
                <Calendar className="w-6 h-6 text-orange-500" />
                Активные прогнозы
              </h2>
              <div className="flex flex-col items-end">
                <span className="text-zinc-500 text-sm font-mono">{matches.length} матчей</span>
                {lastRun && <span className="text-[10px] text-zinc-600 uppercase">Обновлено: {lastRun.toLocaleTimeString()}</span>}
              </div>
            </div>

            <AnimatePresence mode="popLayout">
              {matches.map((match) => (
                <motion.div
                  key={match.id}
                  layout
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  whileHover={{ y: -4, scale: 1.01 }}
                  onClick={() => setSelectedMatch(match)}
                  className={`group relative overflow-hidden rounded-2xl border transition-all duration-500 cursor-pointer ${
                    match.status === 'live' 
                      ? 'bg-[#1e4d2b] border-orange-500/50 shadow-[0_0_20px_rgba(249,115,22,0.15)]' 
                      : 'bg-zinc-900/80 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  {/* Court Texture Overlay */}
                  <div className="absolute inset-0 opacity-10 pointer-events-none bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white/20 via-transparent to-transparent" />
                  
                  <div className="p-5 relative z-10">
                    <div className="flex justify-between items-start mb-4">
                      <div className="flex flex-col">
                        <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.2em] mb-1">
                          {match.tournament}
                        </span>
                        <div className="flex items-center gap-2 text-[9px] text-zinc-500 font-mono uppercase">
                          <MapPin className="w-3 h-3" />
                          {match.surface} • {match.season}
                        </div>
                      </div>
                      {match.status === 'live' && (
                        <div className="flex items-center gap-2 px-2 py-1 bg-red-500/10 rounded-full border border-red-500/20">
                          <div className="w-1.5 h-1.5 bg-red-500 rounded-full animate-pulse" />
                          <span className="text-[10px] font-black text-red-500 uppercase tracking-widest">Live</span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-[1fr_auto_1fr] gap-4 items-center mb-6">
                      <div className="text-center space-y-1">
                        <div className="text-sm font-black text-white group-hover:text-orange-400 transition-colors truncate">
                          {match.player1Name}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500">P1</div>
                      </div>
                      
                      <div className="flex flex-col items-center justify-center min-w-[80px]">
                        {match.status === 'live' ? (
                          <div className="text-2xl font-black text-orange-500 font-mono tracking-tighter bg-black/40 px-3 py-1 rounded-lg border border-white/5">
                            {match.liveScore}
                          </div>
                        ) : match.status === 'completed' ? (
                          <div className="text-lg font-black text-zinc-400 font-mono">
                            {match.result}
                          </div>
                        ) : (
                          <div className="text-xs font-black text-zinc-700 italic">VS</div>
                        )}
                      </div>

                      <div className="text-center space-y-1">
                        <div className="text-sm font-black text-white group-hover:text-orange-400 transition-colors truncate">
                          {match.player2Name}
                        </div>
                        <div className="text-[10px] font-mono text-zinc-500">P2</div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-4 border-t border-white/5">
                      <div className="flex gap-4">
                        <div className="text-center">
                          <div className="text-[8px] text-zinc-500 uppercase font-bold mb-0.5">Odds P1</div>
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-mono text-zinc-300">{match.odds?.p1 || '-'}</span>
                            {match.oddsHistory && match.oddsHistory.p1.length > 1 && (
                              match.oddsHistory.p1[match.oddsHistory.p1.length - 1] < match.oddsHistory.p1[match.oddsHistory.p1.length - 2] ? (
                                <TrendingDown className="w-2.5 h-2.5 text-green-500" />
                              ) : match.oddsHistory.p1[match.oddsHistory.p1.length - 1] > match.oddsHistory.p1[match.oddsHistory.p1.length - 2] ? (
                                <TrendingUp className="w-2.5 h-2.5 text-red-500" />
                              ) : (
                                <Minus className="w-2.5 h-2.5 text-zinc-600" />
                              )
                            )}
                          </div>
                        </div>
                        <div className="text-center">
                          <div className="text-[8px] text-zinc-500 uppercase font-bold mb-0.5">Odds P2</div>
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-mono text-zinc-300">{match.odds?.p2 || '-'}</span>
                            {match.oddsHistory && match.oddsHistory.p2.length > 1 && (
                              match.oddsHistory.p2[match.oddsHistory.p2.length - 1] < match.oddsHistory.p2[match.oddsHistory.p2.length - 2] ? (
                                <TrendingDown className="w-2.5 h-2.5 text-green-500" />
                              ) : match.oddsHistory.p2[match.oddsHistory.p2.length - 1] > match.oddsHistory.p2[match.oddsHistory.p2.length - 2] ? (
                                <TrendingUp className="w-2.5 h-2.5 text-red-500" />
                              ) : (
                                <Minus className="w-2.5 h-2.5 text-zinc-600" />
                              )
                            )}
                          </div>
                        </div>
                      </div>

                      {match.status === 'live' && match.liveProbability && (
                        <div className="flex flex-col items-end">
                          <div className="text-[8px] text-orange-500 uppercase font-black mb-0.5 tracking-widest">Live Prob</div>
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-1 bg-zinc-800 rounded-full overflow-hidden">
                              <motion.div 
                                initial={{ width: 0 }}
                                animate={{ width: `${match.liveProbability}%` }}
                                className="h-full bg-orange-500"
                              />
                            </div>
                            <span className="text-xs font-black text-white font-mono">{match.liveProbability}%</span>
                          </div>
                        </div>
                      )}
                    </div>
                      
                      {predictions[match.id!] && (
                        <div className="flex items-center gap-2 px-3 py-1 bg-orange-500/10 rounded-lg border border-orange-500/20">
                          <Brain className="w-3 h-3 text-orange-500" />
                          <span className="text-[10px] font-bold text-orange-400 uppercase">
                            {predictions[match.id!].predictedWinner.split(' ').pop()}
                          </span>
                        </div>
                      )}
                    </div>
                  </motion.div>
              ))}
            </AnimatePresence>

            {matches.length === 0 && !loading && (
              <div className="text-center py-20 bg-zinc-900/20 border border-dashed border-zinc-800 rounded-3xl">
                <Trophy className="w-12 h-12 text-zinc-800 mx-auto mb-4" />
                <p className="text-zinc-500">Матчи не найдены. Ожидание автоматического цикла...</p>
              </div>
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-8">
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6">
              <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
                <Brain className="w-5 h-5 text-orange-500" />
                AI Мониторинг
              </h3>
              <div className="space-y-4">
                <div className="p-3 bg-zinc-800/30 rounded-xl border border-zinc-800">
                  <div className="text-[10px] text-zinc-500 uppercase font-bold mb-1">Следующий запуск</div>
                  <div className="text-xl font-mono text-orange-500">{autoMode ? formatTime(nextRun) : '--:--'}</div>
                </div>
                <div className="p-3 bg-zinc-800/30 rounded-xl border border-zinc-800">
                  <div className="text-[10px] text-zinc-500 uppercase font-bold mb-1">Статус цикла</div>
                  <div className="text-sm font-mono text-green-500 flex items-center gap-2">
                    {autoMode ? 'Активен (15 мин)' : 'Приостановлен'}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6">
              <h3 className="text-sm font-bold mb-4 flex items-center gap-2 uppercase tracking-widest text-zinc-500">
                <CheckCircle2 className="w-4 h-4 text-green-500" />
                Accuracy / Точность
              </h3>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-zinc-500 uppercase font-bold">Final Accuracy</span>
                  <span className="text-xl font-mono font-bold text-white">
                    {evalResults.filter(e => e.type === 'final').length > 0 
                      ? `${((evalResults.filter(e => e.type === 'final' && e.correct).length / evalResults.filter(e => e.type === 'final').length) * 100).toFixed(1)}%`
                      : "N/A"}
                  </span>
                </div>
                <div className="h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: evalResults.filter(e => e.type === 'final').length > 0 ? `${(evalResults.filter(e => e.type === 'final' && e.correct).length / evalResults.filter(e => e.type === 'final').length) * 100}%` : 0 }}
                    className="h-full bg-green-500"
                  />
                </div>
                
                <div className="pt-2 border-t border-zinc-800">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10px] text-zinc-500 uppercase font-bold">Live Self-Check</span>
                    <span className="text-[10px] font-mono text-orange-500">
                      {evalResults.filter(e => e.type === 'live' && !e.correct).length} Alerts
                    </span>
                  </div>
                </div>

                <div className="space-y-2 max-h-[150px] overflow-y-auto pr-2 custom-scrollbar">
                  {evalResults.map((res, i) => (
                    <div key={i} className={`p-2 rounded-lg bg-zinc-800/30 border border-zinc-800 text-[9px] flex items-center justify-between ${res.type === 'live' && !res.correct ? 'border-orange-500/30 bg-orange-500/5' : ''}`}>
                      <span className="text-zinc-400 truncate max-w-[150px]">{res.details}</span>
                      <span className={`font-black uppercase ${res.correct ? 'text-green-500' : 'text-red-500'}`}>
                        {res.type === 'live' ? (res.correct ? 'OK' : 'Alert') : (res.correct ? 'Match' : 'Miss')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6">
              <h3 className="text-sm font-bold mb-4 flex items-center gap-2 uppercase tracking-widest text-zinc-500">
                <MessageSquare className="w-4 h-4 text-orange-500" />
                AI Chat Assistant
              </h3>
              <div className="flex flex-col h-[400px]">
                <div className="flex-1 overflow-y-auto space-y-4 mb-4 pr-2 custom-scrollbar">
                  {chatHistory.length === 0 && (
                    <div className="text-center py-10 text-zinc-600">
                      <MessageSquare className="w-8 h-8 mx-auto mb-2 opacity-20" />
                      <p className="text-[10px] uppercase tracking-widest">Ask me anything about matches</p>
                    </div>
                  )}
                  {chatHistory.map((msg, i) => (
                    <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] p-3 rounded-2xl text-xs leading-relaxed ${
                        msg.role === 'user' 
                        ? 'bg-orange-500 text-black font-medium rounded-tr-none' 
                        : 'bg-zinc-800 text-zinc-300 rounded-tl-none border border-zinc-700'
                      }`}>
                        <div className="flex items-center gap-2 mb-1 opacity-50 text-[9px] uppercase font-bold">
                          {msg.role === 'user' ? <User className="w-3 h-3" /> : <Brain className="w-3 h-3" />}
                          {msg.role === 'user' ? 'You' : 'Predictor.AI'}
                        </div>
                        {msg.text}
                      </div>
                    </div>
                  ))}
                  {isChatLoading && (
                    <div className="flex justify-start">
                      <div className="bg-zinc-800 text-zinc-500 p-3 rounded-2xl rounded-tl-none border border-zinc-700 animate-pulse">
                        <div className="flex gap-1">
                          <div className="w-1.5 h-1.5 bg-zinc-600 rounded-full animate-bounce" />
                          <div className="w-1.5 h-1.5 bg-zinc-600 rounded-full animate-bounce [animation-delay:0.2s]" />
                          <div className="w-1.5 h-1.5 bg-zinc-600 rounded-full animate-bounce [animation-delay:0.4s]" />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <input 
                    type="text" 
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                    placeholder="Type a message..."
                    className="flex-1 bg-zinc-800 border border-zinc-700 rounded-xl px-4 py-2 text-xs focus:outline-none focus:border-orange-500 transition-colors"
                  />
                  <button 
                    onClick={handleSendMessage}
                    disabled={isChatLoading}
                    className="p-2 bg-orange-500 text-black rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6">
              <h3 className="text-sm font-bold mb-4 flex items-center gap-2 uppercase tracking-widest text-zinc-500">
                <MessageSquare className="w-4 h-4 text-orange-500" />
                Диалоги Агентов
              </h3>
              <div className="space-y-4 max-h-[400px] overflow-y-auto pr-2 custom-scrollbar">
                <AnimatePresence initial={false}>
                  {agentMessages.length === 0 ? (
                    <div className="text-[10px] text-zinc-600 italic">Ожидание начала цикла...</div>
                  ) : (
                    agentMessages.map((msg, idx) => (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        className={`p-3 rounded-xl border ${
                          msg.type === 'thought' 
                            ? 'bg-orange-500/5 border-orange-500/20 text-orange-200/80' 
                            : 'bg-zinc-800/30 border-zinc-800 text-zinc-300'
                        }`}
                      >
                        <div className="flex justify-between items-center mb-1">
                          <span className={`text-[9px] font-bold uppercase tracking-wider ${
                            msg.agent === 'Data Agent' ? 'text-blue-400' :
                            msg.agent === 'Info Agent' ? 'text-purple-400' :
                            msg.agent === 'Predict Agent' ? 'text-green-400' :
                            'text-zinc-500'
                          }`}>
                            {msg.agent}
                          </span>
                          <span className="text-[9px] text-zinc-600 font-mono">{msg.time}</span>
                        </div>
                        <p className={`text-[11px] leading-relaxed ${msg.type === 'thought' ? 'italic font-serif' : 'font-sans'}`}>
                          {msg.type === 'thought' && <span className="mr-1 opacity-50">💭</span>}
                          {msg.text}
                        </p>
                      </motion.div>
                    ))
                  )}
                </AnimatePresence>
              </div>
            </div>

            <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-6">
              <h3 className="text-sm font-bold mb-4 flex items-center gap-2 uppercase tracking-widest text-zinc-500">
                <Activity className="w-4 h-4" />
                Системный Лог
              </h3>
              <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                {logs.length === 0 ? (
                  <div className="text-[10px] text-zinc-600 italic">Ожидание событий...</div>
                ) : (
                  logs.map((log, i) => (
                    <div key={i} className="text-[10px] font-mono border-l border-zinc-800 pl-3 py-1">
                      <span className="text-zinc-600 mr-2">[{log.time}]</span>
                      <span className="text-zinc-400">{log.msg}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-orange-500/5 border border-orange-500/10 rounded-2xl p-6">
              <h3 className="text-lg font-bold mb-2 text-orange-500">Smart Odds Analysis</h3>
              <p className="text-xs text-zinc-400 leading-relaxed space-y-2">
                Система теперь анализирует не только форму игроков, но и:
                <br /><br />
                • <b>Коэффициенты:</b> Поиск валуйных ставок.
                <br />
                • <b>Денежные потоки:</b> Отслеживание аномальных объемов.
                <br />
                • <b>Sentiment:</b> Настроения рынка и движение линии.
              </p>
            </div>
          </div>
        </div>
      </main>

      {/* Match Details Modal */}
      <AnimatePresence>
        {selectedMatch && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedMatch(null)}
              className="absolute inset-0 bg-black/90 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-4xl bg-zinc-900 border border-zinc-800 rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
            >
              {/* Modal Header */}
              <div className="p-6 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/50">
                <div className="flex items-center gap-3">
                  <Trophy className="w-6 h-6 text-orange-500" />
                  <div>
                    <h3 className="font-bold text-lg uppercase tracking-tight">Детали матча / Match Details</h3>
                    <p className="text-xs text-zinc-500 font-mono uppercase">{selectedMatch.tournament} • {selectedMatch.surface}</p>
                  </div>
                </div>
                <button 
                  onClick={() => setSelectedMatch(null)}
                  className="p-2 hover:bg-zinc-800 rounded-full transition-colors"
                >
                  <AlertCircle className="w-6 h-6 text-zinc-500 rotate-45" />
                </button>
              </div>

              {/* Modal Content */}
              <div className="flex-1 overflow-y-auto p-6 space-y-8 custom-scrollbar">
                {/* Visualizer */}
                <TennisCourtVisualizer 
                  match={selectedMatch} 
                  prediction={predictions[selectedMatch.id!]} 
                />

                {/* Odds Trend Tracking */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <OddsTrendChart match={selectedMatch} />
                  <ProbabilityTrendChart match={selectedMatch} />
                </div>

                {/* Score & Players */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-8 items-center bg-zinc-800/20 p-8 rounded-2xl border border-zinc-800">
                  <div className="text-center space-y-2">
                    <div className="text-2xl font-black text-white">{selectedMatch.player1Name}</div>
                    {selectedMatch.p1Stats?.momentum !== undefined && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[8px] uppercase font-bold text-zinc-500">
                          <span>Momentum</span>
                          <span>{selectedMatch.p1Stats.momentum}%</span>
                        </div>
                        <div className="h-1 w-full bg-zinc-800 rounded-full overflow-hidden">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${selectedMatch.p1Stats.momentum}%` }}
                            className="h-full bg-orange-500"
                          />
                        </div>
                      </div>
                    )}
                    {selectedMatch.p1Stats?.surfaceStats && (
                      <div className="text-[10px] text-orange-500 font-mono uppercase">
                        Winrate on {selectedMatch.surface}: {selectedMatch.p1Stats.surfaceStats.winrate}
                      </div>
                    )}
                  </div>
                  <div className="text-center">
                    {selectedMatch.status === 'live' ? (
                      <div className="space-y-2">
                        <div className="text-4xl font-black text-orange-500 font-mono tracking-tighter">{selectedMatch.liveScore}</div>
                        <div className="px-2 py-0.5 bg-red-500/10 text-red-500 text-[10px] font-black rounded-full inline-block animate-pulse">LIVE</div>
                      </div>
                    ) : (
                      <div className="text-4xl font-black text-zinc-800 italic">VS</div>
                    )}
                    <div className="mt-4 flex justify-center gap-4">
                      <div className="text-center">
                        <div className="text-[10px] text-zinc-500 uppercase font-bold">P1 Odds</div>
                        <div className="text-lg font-mono text-white">{selectedMatch.odds?.p1 || '-'}</div>
                      </div>
                      <div className="text-center">
                        <div className="text-[10px] text-zinc-500 uppercase font-bold">P2 Odds</div>
                        <div className="text-lg font-mono text-white">{selectedMatch.odds?.p2 || '-'}</div>
                      </div>
                    </div>
                  </div>
                  <div className="text-center space-y-2">
                    <div className="text-2xl font-black text-white">{selectedMatch.player2Name}</div>
                    {selectedMatch.p2Stats?.momentum !== undefined && (
                      <div className="space-y-1">
                        <div className="flex justify-between text-[8px] uppercase font-bold text-zinc-500">
                          <span>Momentum</span>
                          <span>{selectedMatch.p2Stats.momentum}%</span>
                        </div>
                        <div className="h-1 w-full bg-zinc-800 rounded-full overflow-hidden">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${selectedMatch.p2Stats.momentum}%` }}
                            className="h-full bg-orange-500"
                          />
                        </div>
                      </div>
                    )}
                    {selectedMatch.p2Stats?.surfaceStats && (
                      <div className="text-[10px] text-orange-500 font-mono uppercase">
                        Winrate on {selectedMatch.surface}: {selectedMatch.p2Stats.surfaceStats.winrate}
                      </div>
                    )}
                  </div>
                </div>

                {/* Prediction Section */}
                {predictions[selectedMatch.id!] && (
                  <div className="bg-orange-500/5 border border-orange-500/20 rounded-2xl p-6 space-y-6">
                    <div className="flex items-center justify-between">
                      <h4 className="text-orange-500 font-bold uppercase tracking-widest text-sm flex items-center gap-2">
                        <Brain className="w-5 h-5" />
                        AI Прогноз / AI Prediction
                      </h4>
                      <div className="px-3 py-1 bg-orange-500 text-black text-xs font-black rounded-full">
                        {(predictions[selectedMatch.id!].confidence * 100).toFixed(0)}% CONFIDENCE
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      <div className="space-y-4">
                        <div className="text-2xl font-black text-white">
                          Winner: {predictions[selectedMatch.id!].predictedWinner}
                        </div>
                        <div className="space-y-2">
                          <div className="text-[10px] text-zinc-500 uppercase font-bold">Reasoning / Обоснование</div>
                          <p className="text-sm text-zinc-300 leading-relaxed italic">
                            {predictions[selectedMatch.id!].reasoning}
                          </p>
                        </div>
                      </div>
                      
                      <div className="space-y-4 p-4 bg-orange-500/10 rounded-xl border border-orange-500/20">
                        <div className="flex items-center gap-2 text-orange-500">
                          <Trophy className="w-4 h-4" />
                          <span className="text-xs font-black uppercase tracking-widest">AI Recommendation / Рекомендация</span>
                        </div>
                        <div className="text-lg font-bold text-white">
                          {predictions[selectedMatch.id!].aiRecommendation}
                        </div>
                        <div className="text-[10px] text-zinc-500 uppercase font-bold mt-2">Betting Insights / Инсайды</div>
                        <p className="text-xs text-zinc-400 leading-relaxed italic">
                          {predictions[selectedMatch.id!].bettingInsights}
                        </p>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-white/5">
                      <div className="text-[10px] text-zinc-500 uppercase font-bold mb-2">Market Sentiment / Анализ рынка</div>
                      <p className="text-sm text-zinc-300 leading-relaxed italic">
                        {predictions[selectedMatch.id!].marketSentiment}
                      </p>
                    </div>
                  </div>
                )}

                {/* Advanced Stats */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8 bg-zinc-900/50 p-6 rounded-2xl border border-zinc-800">
                  <div className="space-y-6">
                    <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                      <h5 className="text-xs font-bold uppercase tracking-widest text-orange-500">
                        {selectedMatch.player1Name} - Advanced Stats
                      </h5>
                      {selectedMatch.p1Stats?.momentum && (
                        <div className="flex items-center gap-1.5 px-2 py-0.5 bg-orange-500/10 rounded-full border border-orange-500/20">
                          <Zap className="w-3 h-3 text-orange-500 fill-orange-500" />
                          <span className="text-[10px] font-bold text-orange-500 uppercase">Momentum: {selectedMatch.p1Stats.momentum}%</span>
                        </div>
                      )}
                    </div>
                    
                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-zinc-800/30 p-3 rounded-xl border border-zinc-800/50 hover:border-orange-500/30 transition-colors group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter">1st Serve %</div>
                          <div className="text-xs font-mono text-white">{selectedMatch.p1Stats?.firstServePercentage || '-'}%</div>
                        </div>
                        <div className="h-1 bg-zinc-700 rounded-full overflow-hidden">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${selectedMatch.p1Stats?.firstServePercentage || 0}%` }}
                            className="h-full bg-orange-500"
                          />
                        </div>
                      </div>

                      <div className="bg-zinc-800/30 p-3 rounded-xl border border-zinc-800/50 hover:border-orange-500/30 transition-colors">
                        <div className="flex items-center justify-between">
                          <div className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter">Surface Winrate</div>
                          <div className="flex items-center gap-1">
                            <Target className="w-3 h-3 text-zinc-500" />
                            <div className="text-xs font-mono text-white">{selectedMatch.p1Stats?.surfaceStats?.winrate || '-'}</div>
                          </div>
                        </div>
                        <div className="mt-1 text-[8px] text-zinc-500 uppercase italic">On {selectedMatch.surface}</div>
                      </div>

                      <div className="bg-zinc-800/30 p-3 rounded-xl border border-zinc-800/50">
                        <div className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter mb-1">Double Faults</div>
                        <div className="text-lg font-mono text-white">{selectedMatch.p1Stats?.doubleFaults ?? '-'}</div>
                      </div>

                      <div className="bg-zinc-800/30 p-3 rounded-xl border border-zinc-800/50">
                        <div className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter mb-1">Unforced Errors</div>
                        <div className="text-lg font-mono text-white">{selectedMatch.p1Stats?.unforcedErrors ?? '-'}</div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-6">
                    <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                      <h5 className="text-xs font-bold uppercase tracking-widest text-orange-500">
                        {selectedMatch.player2Name} - Advanced Stats
                      </h5>
                      {selectedMatch.p2Stats?.momentum && (
                        <div className="flex items-center gap-1.5 px-2 py-0.5 bg-orange-500/10 rounded-full border border-orange-500/20">
                          <Zap className="w-3 h-3 text-orange-500 fill-orange-500" />
                          <span className="text-[10px] font-bold text-orange-500 uppercase">Momentum: {selectedMatch.p2Stats.momentum}%</span>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-zinc-800/30 p-3 rounded-xl border border-zinc-800/50 hover:border-orange-500/30 transition-colors group">
                        <div className="flex items-center justify-between mb-2">
                          <div className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter">1st Serve %</div>
                          <div className="text-xs font-mono text-white">{selectedMatch.p2Stats?.firstServePercentage || '-'}%</div>
                        </div>
                        <div className="h-1 bg-zinc-700 rounded-full overflow-hidden">
                          <motion.div 
                            initial={{ width: 0 }}
                            animate={{ width: `${selectedMatch.p2Stats?.firstServePercentage || 0}%` }}
                            className="h-full bg-orange-500"
                          />
                        </div>
                      </div>

                      <div className="bg-zinc-800/30 p-3 rounded-xl border border-zinc-800/50 hover:border-orange-500/30 transition-colors">
                        <div className="flex items-center justify-between">
                          <div className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter">Surface Winrate</div>
                          <div className="flex items-center gap-1">
                            <Target className="w-3 h-3 text-zinc-500" />
                            <div className="text-xs font-mono text-white">{selectedMatch.p2Stats?.surfaceStats?.winrate || '-'}</div>
                          </div>
                        </div>
                        <div className="mt-1 text-[8px] text-zinc-500 uppercase italic">On {selectedMatch.surface}</div>
                      </div>

                      <div className="bg-zinc-800/30 p-3 rounded-xl border border-zinc-800/50">
                        <div className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter mb-1">Double Faults</div>
                        <div className="text-lg font-mono text-white">{selectedMatch.p2Stats?.doubleFaults ?? '-'}</div>
                      </div>

                      <div className="bg-zinc-800/30 p-3 rounded-xl border border-zinc-800/50">
                        <div className="text-[9px] text-zinc-500 uppercase font-bold tracking-tighter mb-1">Unforced Errors</div>
                        <div className="text-lg font-mono text-white">{selectedMatch.p2Stats?.unforcedErrors ?? '-'}</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Head-to-Head Analysis */}
                {predictions[selectedMatch.id!]?.h2hAnalysis && (
                  <div className="bg-zinc-900/50 p-6 rounded-2xl border border-zinc-800 space-y-4">
                    <h5 className="text-xs font-bold uppercase tracking-widest text-orange-500 flex items-center gap-2">
                      <Users className="w-4 h-4" />
                      Head-to-Head Analysis / Анализ личных встреч
                    </h5>
                    <p className="text-sm text-zinc-300 leading-relaxed italic">
                      {predictions[selectedMatch.id!].h2hAnalysis}
                    </p>
                  </div>
                )}

                {/* Player Stats Comparison */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {/* Player 1 Stats */}
                  <div className="space-y-4">
                    <h5 className="text-sm font-bold uppercase tracking-widest text-zinc-500 border-b border-zinc-800 pb-2">
                      {selectedMatch.player1Name} - Last Matches
                    </h5>
                    <div className="space-y-2">
                      {selectedMatch.p1Stats?.lastMatches.map((m, i) => (
                        <div key={i} className="flex items-center justify-between p-3 bg-zinc-800/30 rounded-xl border border-zinc-800/50 text-xs">
                          <div className="flex flex-col">
                            <span className="text-zinc-400 font-mono">{m.date}</span>
                            <span className="font-bold">vs {m.opponent}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-zinc-500">{m.score}</span>
                            <span className={`font-black uppercase ${m.result === 'W' ? 'text-green-500' : 'text-red-500'}`}>
                              {m.result}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Player 2 Stats */}
                  <div className="space-y-4">
                    <h5 className="text-sm font-bold uppercase tracking-widest text-zinc-500 border-b border-zinc-800 pb-2">
                      {selectedMatch.player2Name} - Last Matches
                    </h5>
                    <div className="space-y-2">
                      {selectedMatch.p2Stats?.lastMatches.map((m, i) => (
                        <div key={i} className="flex items-center justify-between p-3 bg-zinc-800/30 rounded-xl border border-zinc-800/50 text-xs">
                          <div className="flex flex-col">
                            <span className="text-zinc-400 font-mono">{m.date}</span>
                            <span className="font-bold">vs {m.opponent}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-zinc-500">{m.score}</span>
                            <span className={`font-black uppercase ${m.result === 'W' ? 'text-green-500' : 'text-red-500'}`}>
                              {m.result}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Money Flow Visualization */}
                {selectedMatch.moneyFlow && (
                  <div className="p-6 bg-zinc-800/50 border border-zinc-800 rounded-2xl">
                    <div className="flex items-center gap-2 mb-4">
                      <Activity className="w-5 h-5 text-orange-500" />
                      <h4 className="text-sm font-bold uppercase tracking-widest">Live Money Flow / Денежные потоки</h4>
                    </div>
                    <p className="text-sm text-zinc-400 font-mono leading-relaxed italic">
                      {selectedMatch.moneyFlow}
                    </p>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-6 border-t border-zinc-800 bg-zinc-900/80 flex items-center justify-between">
                <div className="text-[10px] text-zinc-600 font-mono uppercase">
                  Data updated: {new Date().toLocaleTimeString()}
                </div>
                <button 
                  onClick={() => setSelectedMatch(null)}
                  className="px-6 py-2 bg-zinc-800 hover:bg-zinc-700 text-white rounded-xl text-sm font-bold transition-all"
                >
                  Закрыть / Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
