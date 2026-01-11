import React, { useEffect, useRef } from 'react';
import { LogEntry } from '../types';

interface StatusLogProps {
  logs: LogEntry[];
}

const StatusLog: React.FC<StatusLogProps> = ({ logs }) => {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  if (logs.length === 0) return null;

  return (
    <div className="w-full max-w-2xl mx-auto mt-6 bg-slate-900 rounded-lg p-4 font-mono text-sm h-64 overflow-y-auto shadow-inner border border-slate-700">
      <div className="space-y-2">
        {logs.map((log) => (
          <div key={log.id} className="flex items-start space-x-2">
            <span className="text-slate-500 shrink-0">
              [{new Date(log.timestamp).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' })}]
            </span>
            <span className={`
              break-words
              ${log.type === 'error' ? 'text-red-400' : ''}
              ${log.type === 'success' ? 'text-green-400' : ''}
              ${log.type === 'warning' ? 'text-yellow-400' : ''}
              ${log.type === 'info' ? 'text-slate-300' : ''}
            `}>
              {log.message}
            </span>
          </div>
        ))}
        <div ref={endRef} />
      </div>
    </div>
  );
};

export default StatusLog;