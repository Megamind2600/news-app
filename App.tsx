import React, { useState, useRef, useEffect, useCallback } from 'react';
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
  
  // Audio Player State
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1.0);
  
  const audioRef = useRef<HTMLAudioElement>(null);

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
    setAudioUrl(null);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);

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
      const TARGET_TOTAL_ARTICLES = 12;
      const quotaPerTopic = Math.ceil(TARGET_TOTAL_ARTICLES / selectedTopics.length);

      const articlesToProcess = selectedTopics.flatMap(topic => {
        const topicArticles = articles.filter(a => a.topic === topic);
        return topicArticles.slice(0, quotaPerTopic);
      });

      addLog(`Selected ${articlesToProcess.length} top stories for summarization.`);

      for (const article of articlesToProcess) {
        addLog(`Processing: "${article.title.substring(0, 40)}..."`);
        const draftSummary = await summarizeArticle(article);
        if (!draftSummary) continue;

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
        addLog("Encoding audio...", 'info');
        const wavBlob = bufferToWav(buffer);
        const url = URL.createObjectURL(wavBlob);
        setAudioUrl(url);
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

  // --- AUDIO PLAYER CONTROLS ---

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
    } else {
      audioRef.current.play();
    }
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration);
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setCurrentTime(0);
    if (audioRef.current) audioRef.current.currentTime = 0;
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const skip = (seconds: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = Math.min(Math.max(audioRef.current.currentTime + seconds, 0), duration);
    }
  };

  const toggleSpeed = () => {
    const speeds = [0.75, 1.0, 1.25, 1.5, 2.0];
    const currentIndex = speeds.indexOf(playbackRate);
    const nextSpeed = speeds[(currentIndex + 1) % speeds.length];
    setPlaybackRate(nextSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextSpeed;
    }
  };

  const formatTime = (time: number) => {
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);
    return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
  };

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
        {status === 'COMPLETED' && audioUrl && (
          <div className="bg-white rounded-2xl shadow-xl p-8 mb-8 border border-slate-100 animate-fade-in-up">
            <div className="flex flex-col items-center space-y-6">
              <h3 className="text-lg font-semibold text-slate-800">Your Daily Brief is Ready</h3>
              
              {/* Visualizer & Visual Status */}
              <div className="w-full bg-slate-50 rounded-xl h-24 flex items-center justify-center relative overflow-hidden border border-slate-100">
                <Visualizer isPlaying={isPlaying} />
              </div>

              {/* HTML5 Audio Element (Hidden) */}
              <audio 
                ref={audioRef}
                src={audioUrl}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onTimeUpdate={handleTimeUpdate}
                onLoadedMetadata={handleLoadedMetadata}
                onEnded={handleEnded}
              />

              {/* Custom Controls */}
              <div className="w-full space-y-4">
                
                {/* Progress Bar */}
                <div className="flex items-center space-x-3">
                  <span className="text-xs font-mono text-slate-500 w-10 text-right">{formatTime(currentTime)}</span>
                  <input
                    type="range"
                    min="0"
                    max={duration || 0}
                    step="0.1"
                    value={currentTime}
                    onChange={handleSeek}
                    className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                  />
                  <span className="text-xs font-mono text-slate-500 w-10">{formatTime(duration)}</span>
                </div>

                {/* Main Buttons */}
                <div className="flex items-center justify-between sm:justify-center sm:space-x-12">
                  
                  {/* Speed Toggle */}
                  <button 
                    onClick={toggleSpeed}
                    className="text-xs font-bold text-slate-500 hover:text-indigo-600 w-12 py-1 rounded border border-slate-200 hover:border-indigo-300 transition"
                  >
                    {playbackRate}x
                  </button>

                  {/* Skip Back */}
                  <button onClick={() => skip(-10)} className="p-2 text-slate-600 hover:text-indigo-600 hover:bg-slate-50 rounded-full transition">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12.066 11.2a1 1 0 000 1.6l5.334 4A1 1 0 0019 16V8a1 1 0 00-1.6-.8l-5.333 4zM4.066 11.2a1 1 0 000 1.6l5.334 4A1 1 0 0011 16V8a1 1 0 00-1.6-.8l-5.334 4z" />
                    </svg>
                  </button>

                  {/* Play / Pause */}
                  <button 
                    onClick={togglePlay}
                    className="w-16 h-16 flex items-center justify-center bg-indigo-600 text-white rounded-full hover:bg-indigo-700 shadow-lg hover:shadow-indigo-500/40 transition transform hover:scale-105"
                  >
                    {isPlaying ? (
                      <svg className="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 9v6m4-6v6" />
                      </svg>
                    ) : (
                      <svg className="w-8 h-8 ml-1" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                      </svg>
                    )}
                  </button>

                  {/* Skip Forward */}
                  <button onClick={() => skip(10)} className="p-2 text-slate-600 hover:text-indigo-600 hover:bg-slate-50 rounded-full transition">
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
                    </svg>
                  </button>
                  
                  {/* Spacer for symmetry with speed button */}
                  <div className="w-12" />

                </div>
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

// --- Utility: AudioBuffer to WAV ---
function bufferToWav(buffer: AudioBuffer): Blob {
  const numOfChan = buffer.numberOfChannels;
  const length = buffer.length * numOfChan * 2 + 44;
  const bufferArr = new ArrayBuffer(length);
  const view = new DataView(bufferArr);
  const channels = [];
  let i, sample;
  let offset = 0;
  let pos = 0;

  // write WAVE header
  setUint32(0x46464952); // "RIFF"
  setUint32(length - 8); // file length - 8
  setUint32(0x45564157); // "WAVE"

  setUint32(0x20746d66); // "fmt " chunk
  setUint32(16); // length = 16
  setUint16(1); // PCM (uncompressed)
  setUint16(numOfChan);
  setUint32(buffer.sampleRate);
  setUint32(buffer.sampleRate * 2 * numOfChan); // avg. bytes/sec
  setUint16(numOfChan * 2); // block-align
  setUint16(16); // 16-bit (hardcoded in this case)

  setUint32(0x61746164); // "data" - chunk
  setUint32(length - pos - 4); // chunk length

  // write interleaved data
  for(i = 0; i < buffer.numberOfChannels; i++)
     channels.push(buffer.getChannelData(i));

  while(pos < buffer.length) {
     for(i = 0; i < numOfChan; i++) {
         // interleave channels
         sample = Math.max(-1, Math.min(1, channels[i][pos])); // clamp
         sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767)|0; // scale to 16-bit signed int
         view.setInt16(44 + offset, sample, true); // write 16-bit sample
         offset += 2;
     }
     pos++;
  }

  // helper functions
  function setUint16(data: number) {
    view.setUint16(pos, data, true);
    pos += 2;
  }
  function setUint32(data: number) {
    view.setUint32(pos, data, true);
    pos += 4;
  }

  return new Blob([bufferArr], { type: 'audio/wav' });
}

export default App;