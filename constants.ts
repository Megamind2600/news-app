import { Topic } from './types';

// Using a CORS proxy to fetch RSS feeds from the browser
export const CORS_PROXY = 'https://api.allorigins.win/raw?url=';

export const RSS_FEEDS: Record<Topic, string[]> = {
  [Topic.POLITICS]: [
    'https://www.livemint.com/rss/politics',
    'https://www.cnbctv18.com/commonfeeds/v1/cne/rss/politics.xml',
    'https://www.cnbctv18.com/commonfeeds/v1/cne/rss/india.xml',
    'https://www.business-standard.com/rss/india-216.rss',
  ],
  [Topic.GLOBAL_AFFAIRS]: [
    'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms',
    'https://www.livemint.com/rss/markets',
    'https://www.livemint.com/rss/news',
    'https://www.cnbctv18.com/commonfeeds/v1/cne/rss/market.xml',
    'https://www.cnbctv18.com/commonfeeds/v1/cne/rss/latest.xml',
    'https://www.business-standard.com/rss/markets-106.rss',
    'https://www.business-standard.com/rss/home_page_top_stories.rss',
  ],
  [Topic.TECHNOLOGY]: [
    'https://www.livemint.com/rss/technology',
    'https://economictimes.indiatimes.com/tech/rssfeeds/13357270.cms',
    'https://www.wionews.com/feeds/technology.xml',
    'https://techcrunch.com/feed/',
  ],
};

// Configuration
export const SIMILARITY_THRESHOLD = 0.75; // Strictness for hallucination check
export const MAX_ARTICLES_PER_TOPIC = 10; // Increased limit to support dynamic balancing
export const AUDIO_SAMPLE_RATE = 24000;