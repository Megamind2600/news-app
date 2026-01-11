import React, { useState, useRef, useCallback } from 'react';
import { Topic, ProcessingStatus, LogEntry, SummarizedArticle } from './types';
import TopicSelector from './components/TopicSelector';
import StatusLog from './components/StatusLog';
import Visualizer from './components/Visualizer';
import { fetchArticles } from './services/rssService';
import { summarizeArticle, verifySummary, generateAudioBrief } from './services/geminiService';

function App() {
  const [selectedTopics, setSelectedTopics] = useState<Topic[]>([]);
  const [status, setStatus] = useState<ProcessingStatus>('IDLE');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);

  const addLog = (message: string, type: LogEntry['type'] = 'info') => {
    setLogs(prev => [...prev, {
      id: Math.random().toString(36).substring(7),
      message,
      type,
      timestamp: Date.now()
    }]);
  };

  const handleTopicToggle = (topic: Topic) => {
    setSelectedTopics(prev => 
      prev.includes(topic) 
        ? prev.filter(t => t !== topic)
        : prev.length < 3 ? [...prev, topic] : prev
    );
  };

  const processBrief = async () => {
    if (selectedTopics.length === 0) return;
    
    setStatus('FETCHING_RSS');
    setLogs([]);
    setAudioBuffer(null);
    addLog("Initializing executive brief generation...");

    try {
      // 1. Fetch
      addLog(`Fetching RSS feeds for: ${selectedTopics.join(', ')}...`);
      addLog(`Searching last 48 hours for sufficient volume...`);
      const articles = await fetchArticles(selectedTopics);
      addLog(`Found ${articles.length} relevant articles from sources.`, 'success');

      if (articles.length === 0) {
        addLog("No articles found. Try again later.", "warning");
        setStatus('IDLE');
        return;
      }

      // 2. Filter & Summarize
      setStatus('ANALYZING');
      addLog("Analyzing content and generating summaries...");
      
      const summarizedArticles: SummarizedArticle[] = [];
      
      // Target ~500-600 words total @ 50 words per summary => ~10-12 articles total.
      const TARGET_TOTAL_ARTICLES = 12;
      const quotaPerTopic = Math.ceil(TARGET_TOTAL_ARTICLES / selectedTopics.length);

      // Select articles evenly across topics, taking the newest ones first
      const articlesToProcess = selectedTopics.flatMap(topic => {
        const topicArticles = articles.filter(a => a.topic === topic);
        return topicArticles.slice(0, quotaPerTopic);
      });

      addLog(`Selected ${articlesToProcess.length} top stories for summarization.`);

      for (const article of articlesToProcess) {
        addLog(`Processing: "${article.title.substring(0, 40)}..."`);
        
        // Draft Summary
        const draftSummary = await summarizeArticle(article);
        if (!draftSummary) {
          addLog("Failed to summarize, skipping.", "warning");
          continue;
        }

        // Verification
        addLog("Verifying factual consistency (Embedding Check)...", "info");
        const { score, isVerified } = await verifySummary(article.description || article.title, draftSummary);
        
        if (isVerified) {
          addLog(`✓ Verified (Score: ${score.toFixed(2)})`, 'success');
          summarizedArticles.push({
            ...article,
            summary: draftSummary,
            verificationScore: score,
            isVerified: true
          });
        } else {
          addLog(`✗ Rejected low confidence summary (Score: ${score.toFixed(2)})`, 'warning');
        }
      }

      addLog(`Final brief contains ${summarizedArticles.length} verified items.`, 'success');

      if (summarizedArticles.length === 0) {
        addLog("No articles passed verification.", "error");
        setStatus('IDLE');
        return;
      }

      // 3. Generate Audio
      setStatus('GENERATING_AUDIO');
      addLog("Synthesizing audio voice note (Gemini TTS)...");
      const buffer = await generateAudioBrief(summarizedArticles);
      
      if (buffer) {
        setAudioBuffer(buffer);
        addLog("Audio brief ready.", 'success');
        setStatus('COMPLETED');
      } else {
        throw new Error("Failed to generate audio buffer");
      }

    } catch (error) {
      console.error(error);
      addLog(`System Error: ${(error as Error).message}`, 'error');
      setStatus('ERROR');
    }
  };

  const playAudio = useCallback(() => {
    if (!audioBuffer) return;

    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }

    // Stop if currently playing
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
      } catch (e) { /* ignore */ }
    }

    const source = audioContextRef.current.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(audioContextRef.current.destination);
    source.onended = () => setIsPlaying(false);
    
    source.start();
    sourceNodeRef.current = source;
    setIsPlaying(true);
  }, [audioBuffer]);

  const stopAudio = useCallback(() => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
      } catch (e) { /* ignore */ }
      setIsPlaying(false);
    }
  }, []);

  return (
    <div className="min-h-screen flex flex-col items-center py-12 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto">
      
      {/* Header */}
      <header className="text-center mb-12">
        <h1 className="text-4xl font-bold text-slate-900 mb-2 font-serif tracking-tight">
          ExecBrief<span className="text-indigo-600">.ai</span>
        </h1>
        <p className="text-lg text-slate-600 max-w-2xl mx-auto">
          Daily AI-curated audio briefs for the modern executive. 
          Neutral. Verified. Concise.
        </p>
      </header>

      {/* Main Content */}
      <main className="w-full">
        
        {/* Selection Phase */}
        <section className={`transition-opacity duration-500 ${status === 'IDLE' || status === 'COMPLETED' ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}>
          <h2 className="text-xl font-semibold text-slate-800 mb-4 font-serif">1. Select Topics of Interest</h2>
          <TopicSelector 
            selectedTopics={selectedTopics} 
            onToggle={handleTopicToggle} 
            disabled={status !== 'IDLE' && status !== 'COMPLETED' && status !== 'ERROR'}
          />
        </section>

        {/* Action Button */}
        <div className="flex justify-center mb-8">
           {status === 'IDLE' || status === 'ERROR' || status === 'COMPLETED' ? (
             <button
              onClick={processBrief}
              disabled={selectedTopics.length === 0}
              className={`
                px-8 py-4 rounded-full font-bold text-lg shadow-lg transform transition hover:scale-105
                ${selectedTopics.length === 0 
                  ? 'bg-slate-300 text-slate-500 cursor-not-allowed' 
                  : 'bg-indigo-600 text-white hover:bg-indigo-700 hover:shadow-indigo-500/30'}
              `}
             >
               {status === 'COMPLETED' ? 'Generate New Brief' : 'Generate Audio Brief'}
             </button>
           ) : (
             <div className="flex flex-col items-center">
               <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600 mb-2"></div>
               <span className="text-indigo-600 font-medium">
                 {status === 'FETCHING_RSS' && 'Scanning global wires...'}
                 {status === 'ANALYZING' && 'Synthesizing and verifying...'}
                 {status === 'GENERATING_AUDIO' && 'Recording voice note...'}
               </span>
             </div>
           )}
        </div>

        {/* Audio Player */}
        {status === 'COMPLETED' && audioBuffer && (
          <div className="bg-white rounded-2xl shadow-xl p-8 mb-8 border border-slate-100 animate-fade-in-up">
            <div className="flex flex-col items-center space-y-4">
              <h3 className="text-lg font-semibold text-slate-800">Your Daily Brief is Ready</h3>
              
              <div className="w-full bg-slate-100 rounded-full h-16 flex items-center justify-center relative overflow-hidden">
                <Visualizer isPlaying={isPlaying} />
              </div>

              <div className="flex space-x-4">
                {!isPlaying ? (
                  <button 
                    onClick={playAudio}
                    className="flex items-center space-x-2 bg-indigo-600 text-white px-6 py-3 rounded-full hover:bg-indigo-700 transition"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span>Play Brief</span>
                  </button>
                ) : (
                  <button 
                    onClick={stopAudio}
                    className="flex items-center space-x-2 bg-slate-800 text-white px-6 py-3 rounded-full hover:bg-slate-900 transition"
                  >
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 9v6m4-6v6m7-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span>Pause</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Logs */}
        <StatusLog logs={logs} />
        
      </main>

      {/* Footer */}
      <footer className="mt-16 text-slate-400 text-sm">
        <p>&copy; {new Date().getFullYear()} ExecBrief.ai. Content sourced from public feeds.</p>
      </footer>
    </div>
  );
}

export default App;