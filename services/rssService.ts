import { Article, Topic } from '../types';
import { CORS_PROXY, RSS_FEEDS } from '../constants';

export const fetchArticles = async (topics: Topic[]): Promise<Article[]> => {
  let allArticles: Article[] = [];
  // Use 48 hours (2 days) to ensure enough content if today's news volume is low
  const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
  const MIN_ARTICLES_THRESHOLD = 5;

  // Process each topic
  const topicPromises = topics.map(async (topic) => {
    let articles: Article[] = [];
    
    // 1. Try configured primary feeds first
    const primaryFeeds = RSS_FEEDS[topic] || [];
    const primaryPromises = primaryFeeds.map(url => fetchFeed(url, topic));
    const primaryResults = await Promise.all(primaryPromises);
    articles = primaryResults.flat();

    // Check how many primary articles are actually recent
    const recentPrimaryCount = articles.filter(a => {
      const pubDate = new Date(a.pubDate);
      // If date is invalid, we count it (benefit of doubt), otherwise check timeframe
      return isNaN(pubDate.getTime()) || pubDate >= twoDaysAgo;
    }).length;

    // 2. Fallback or Augment with Google News if volume is low
    if (recentPrimaryCount < MIN_ARTICLES_THRESHOLD) {
      console.log(`[${topic}] Low volume (${recentPrimaryCount} recent articles). Augmenting with Google News.`);
      
      // Construct a Google News RSS URL
      // We use 'en-IN' and 'IN' because the primary feeds are India-centric (Mint, CNBC-TV18)
      // and the user context implies India.
      const query = encodeURIComponent(topic);
      const googleNewsUrl = `https://news.google.com/rss/search?q=${query}&hl=en-IN&gl=IN&ceid=IN:en`;
      
      const fallbackArticles = await fetchFeed(googleNewsUrl, topic);
      
      if (fallbackArticles.length > 0) {
        console.log(`[${topic}] Added ${fallbackArticles.length} articles from Google News.`);
        articles = [...articles, ...fallbackArticles];
      } else {
        console.warn(`[${topic}] Google News fallback returned no results.`);
      }
    }

    return articles;
  });

  const results = await Promise.all(topicPromises);
  allArticles = results.flat();

  // Filter by date (last 48 hours) again for the combined list
  const recentArticles = allArticles.filter(a => {
    const pubDate = new Date(a.pubDate);
    // If date is invalid, we accept it cautiously, or rely on sorting to push it down if needed
    if (isNaN(pubDate.getTime())) return true;
    return pubDate >= twoDaysAgo;
  });

  // Deduplicate based on title slug
  const uniqueArticles = deduplicateArticles(recentArticles);

  // Sort by date descending (newest first)
  return uniqueArticles.sort((a, b) => {
    const dateA = new Date(a.pubDate).getTime();
    const dateB = new Date(b.pubDate).getTime();
    // Handle invalid dates by treating them as older
    const valA = isNaN(dateA) ? 0 : dateA;
    const valB = isNaN(dateB) ? 0 : dateB;
    return valB - valA;
  });
};

const fetchFeed = async (url: string, topic: Topic): Promise<Article[]> => {
  try {
    const response = await fetch(`${CORS_PROXY}${encodeURIComponent(url)}`);
    if (!response.ok) throw new Error(`Failed to fetch ${url}`);
    const text = await response.text();
    return parseRSS(text, topic);
  } catch (error) {
    console.warn(`Error fetching RSS feed ${url}:`, error);
    return [];
  }
};

const parseRSS = (xmlText: string, topic: Topic): Article[] => {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, "text/xml");
  const items = Array.from(xmlDoc.querySelectorAll("item, entry"));

  return items.map(item => {
    const title = item.querySelector("title")?.textContent || "No Title";
    // Atom uses link href, RSS uses link text content
    const link = item.querySelector("link")?.textContent || item.querySelector("link")?.getAttribute("href") || "";
    
    // Try multiple fields for description/summary
    const description = item.querySelector("description")?.textContent || 
                        item.querySelector("summary")?.textContent || 
                        item.querySelector("content")?.textContent || 
                        "";
                        
    // Try multiple fields for date
    const pubDate = item.querySelector("pubDate")?.textContent || 
                    item.querySelector("published")?.textContent || 
                    item.querySelector("updated")?.textContent || 
                    new Date().toISOString();
                    
    const source = item.querySelector("source")?.textContent || 
                   xmlDoc.querySelector("channel > title")?.textContent || 
                   "Unknown Source";

    return {
      title: cleanText(title),
      link,
      description: cleanText(description),
      pubDate,
      source: cleanText(source),
      topic
    };
  });
};

const cleanText = (html: string): string => {
  if (!html) return "";
  const tmp = document.createElement("DIV");
  tmp.innerHTML = html;
  return (tmp.textContent || tmp.innerText || "").trim().replace(/\s+/g, ' ');
};

const deduplicateArticles = (articles: Article[]): Article[] => {
  const seen = new Set<string>();
  return articles.filter(article => {
    // Create a simplified slug for comparison
    const slug = article.title.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seen.has(slug)) return false;
    seen.add(slug);
    return true;
  });
};