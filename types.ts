export enum Topic {
  POLITICS = 'Politics',
  GLOBAL_AFFAIRS = 'Global Affairs',
  TECHNOLOGY = 'Technology',
}

export interface Article {
  title: string;
  link: string;
  description: string;
  contentSnippet?: string;
  pubDate: string;
  source: string;
  topic: Topic;
}

export interface SummarizedArticle extends Article {
  summary: string;
  verificationScore: number;
  isVerified: boolean;
}

export type ProcessingStatus = 
  | 'IDLE'
  | 'FETCHING_RSS'
  | 'ANALYZING'
  | 'GENERATING_AUDIO'
  | 'COMPLETED'
  | 'ERROR';

export interface LogEntry {
  id: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  timestamp: number;
}