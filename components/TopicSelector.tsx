import React from 'react';
import { Topic } from '../types';

interface TopicSelectorProps {
  selectedTopics: Topic[];
  onToggle: (topic: Topic) => void;
  disabled: boolean;
}

const TopicSelector: React.FC<TopicSelectorProps> = ({ selectedTopics, onToggle, disabled }) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
      {Object.values(Topic).map((topic) => {
        const isSelected = selectedTopics.includes(topic);
        return (
          <button
            key={topic}
            onClick={() => onToggle(topic)}
            disabled={disabled}
            className={`
              relative p-6 rounded-xl border-2 text-left transition-all duration-200
              ${isSelected 
                ? 'border-indigo-600 bg-indigo-50 text-indigo-900 shadow-md' 
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
              }
              ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
            `}
          >
            <div className="flex items-center justify-between">
              <span className={`font-serif text-lg font-medium ${isSelected ? 'text-indigo-900' : 'text-slate-900'}`}>
                {topic}
              </span>
              {isSelected && (
                <svg className="w-6 h-6 text-indigo-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
              )}
            </div>
            <p className="mt-2 text-sm text-slate-500">
              {topic === Topic.POLITICS && "Legislative updates, elections, and policy shifts."}
              {topic === Topic.GLOBAL_AFFAIRS && "International markets, conflicts, and trade."}
              {topic === Topic.TECHNOLOGY && "Innovation, AI, startups, and market disruption."}
            </p>
          </button>
        );
      })}
    </div>
  );
};

export default TopicSelector;