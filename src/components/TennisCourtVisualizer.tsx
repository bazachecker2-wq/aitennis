import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Activity, MessageSquare } from "lucide-react";

interface TennisCourtVisualizerProps {
  match: {
    player1Name: string;
    player2Name: string;
    liveScore?: string;
    surface: string;
    liveProbability?: number;
    liveProbabilityHistory?: { p1: number, p2: number, time: string }[];
  };
  prediction?: {
    bettingInsights?: string;
    predictedWinner?: string;
  };
}

export const TennisCourtVisualizer: React.FC<TennisCourtVisualizerProps> = ({ match, prediction }) => {
  const [ballPos, setBallPos] = useState({ x: 50, y: 50 });
  const [commentary, setCommentary] = useState<string[]>([]);
  const [activePlayer, setActivePlayer] = useState(1);

  const p1Prob = match.liveProbabilityHistory?.length 
    ? match.liveProbabilityHistory[match.liveProbabilityHistory.length - 1].p1 
    : 50;
  const p2Prob = 100 - p1Prob;

  // Simulate ball movement and commentary based on live score
  useEffect(() => {
    const interval = setInterval(() => {
      const isP1Turn = Math.random() > 0.5;
      setActivePlayer(isP1Turn ? 1 : 2);
      setBallPos({
        x: isP1Turn ? 20 + Math.random() * 20 : 60 + Math.random() * 20,
        y: 20 + Math.random() * 60
      });

      const events = [
        `${match.player1Name} hits a powerful forehand! / ${match.player1Name} наносит мощный удар справа!`,
        `${match.player2Name} returns with a slice. / ${match.player2Name} отвечает резаным ударом.`,
        "Long rally in progress... / Идет долгий розыгрыш...",
        "Great defensive play! / Отличная игра в защите!",
        `${isP1Turn ? match.player1Name : match.player2Name} approaches the net. / ${isP1Turn ? match.player1Name : match.player2Name} выходит к сетке.`
      ];
      const newMsg = events[Math.floor(Math.random() * events.length)];
      setCommentary(prev => [newMsg, ...prev].slice(0, 5));
    }, 3000);

    return () => clearInterval(interval);
  }, [match]);

  const courtColor = match.surface === 'clay' ? 'bg-[#d35400]' : match.surface === 'grass' ? 'bg-[#27ae60]' : 'bg-[#2980b9]';

  return (
    <div className="space-y-6">
      {/* Tennis Court */}
      <div className={`relative w-full aspect-[16/9] ${courtColor} rounded-xl border-4 border-white overflow-hidden shadow-2xl`}>
        {/* Court Lines */}
        <div className="absolute inset-0 border-2 border-white/30 m-4" />
        <div className="absolute inset-y-0 left-1/2 w-1 bg-white/50" /> {/* Net */}
        <div className="absolute inset-x-0 top-1/2 h-0.5 bg-white/30" />
        
        {/* Players */}
        <motion.div 
          animate={{ y: activePlayer === 1 ? ballPos.y - 5 : 45 }}
          className="absolute left-8 top-1/2 -translate-y-1/2 w-4 h-12 bg-white rounded-sm shadow-lg flex items-center justify-center"
        >
          <div className="w-1 h-6 bg-zinc-800" />
        </motion.div>
        <motion.div 
          animate={{ y: activePlayer === 2 ? ballPos.y - 5 : 45 }}
          className="absolute right-8 top-1/2 -translate-y-1/2 w-4 h-12 bg-white rounded-sm shadow-lg flex items-center justify-center"
        >
          <div className="w-1 h-6 bg-zinc-800" />
        </motion.div>

        {/* Ball */}
        <motion.div
          animate={{ 
            left: `${ballPos.x}%`, 
            top: `${ballPos.y}%`,
            scale: [1, 1.5, 1] 
          }}
          transition={{ duration: 0.8, ease: "easeInOut" }}
          className="absolute w-3 h-3 bg-[#ccff00] rounded-full shadow-[0_0_10px_#ccff00] z-10"
        />

        {/* Score Overlay */}
        <div className="absolute top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
          <div className="px-4 py-1 bg-black/50 backdrop-blur-md rounded-full border border-white/20 text-white font-mono text-sm font-bold shadow-lg">
            {match.liveScore || "0-0"}
          </div>
          
          {/* Win Probability Meter */}
          <div className="w-48 h-1.5 bg-zinc-800/50 rounded-full overflow-hidden border border-white/10 flex">
            <motion.div 
              initial={{ width: "50%" }}
              animate={{ width: `${p1Prob}%` }}
              className="h-full bg-orange-500 shadow-[0_0_10px_rgba(249,115,22,0.5)]"
            />
            <motion.div 
              initial={{ width: "50%" }}
              animate={{ width: `${p2Prob}%` }}
              className="h-full bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.5)]"
            />
          </div>
          <div className="flex justify-between w-48 text-[8px] font-black uppercase tracking-widest text-white/70 px-1">
            <span>{p1Prob.toFixed(0)}%</span>
            <span>WIN PROBABILITY</span>
            <span>{p2Prob.toFixed(0)}%</span>
          </div>
        </div>

        {/* Live Insight Ticker */}
        {prediction?.bettingInsights && (
          <div className="absolute bottom-4 left-0 right-0 overflow-hidden bg-black/60 backdrop-blur-sm py-1 border-y border-white/10">
            <motion.div 
              animate={{ x: ["100%", "-100%"] }}
              transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
              className="whitespace-nowrap text-[10px] font-bold text-orange-500 uppercase tracking-widest"
            >
              LIVE INSIGHT: {prediction.bettingInsights} • LIVE INSIGHT: {prediction.bettingInsights}
            </motion.div>
          </div>
        )}
      </div>

      {/* Live Commentary */}
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-4 h-40 overflow-hidden flex flex-col">
        <div className="flex items-center gap-2 mb-3 text-orange-500 font-bold uppercase tracking-widest text-xs">
          <MessageSquare className="w-4 h-4" />
          Live Commentary / Комментарии
        </div>
        <div className="flex-1 space-y-2 overflow-y-auto pr-2 custom-scrollbar">
          <AnimatePresence initial={false}>
            {commentary.map((msg, i) => (
              <motion.div
                key={msg + i}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                className="text-xs text-zinc-400 border-l-2 border-orange-500/30 pl-3 py-1 italic"
              >
                {msg}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
};
