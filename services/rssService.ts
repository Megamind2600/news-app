import { Article, Topic } from '../types';
import { CORS_PROXY, RSS_FEEDS } from '../constants';

export const fetchArticles = async (topics: Topic[]): Promise<Article[]> => {
  let allArticles: Article[] = [];
  // Use 48 hours (2 days) to ensure enough content if today's news volume is low
  const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);

  const fetchPromises = topics.flatMap(topic => 
    RSS_FEEDS[topic].map(async (url) => {
      try {
        const response = await fetch(`${CORS_PROXY}${encodeURIComponent(url)}`);
        if (!response.ok) throw new Error(`Failed to fetch ${url}`);
        const text = await response.text();
        const parsed = parseRSS(text, topic);
        return parsed;
      } catch (error) {
        console.warn(`Error fetching RSS feed ${url}:`, error);
        return [];
      }
    })
  );

  const results = await Promise.all(fetchPromises);
  
  results.forEach(articles => {
    allArticles = [...allArticles, ...articles];
  });

  // Filter by date (last 48 hours)
  const recentArticles = allArticles.filter(a => {
    const pubDate = new Date(a.pubDate);
    return pubDate >= twoDaysAgo;
  });

  // Deduplicate
  const uniqueArticles = deduplicateArticles(recentArticles);

  // Sort by date descending (newest first)
  // This ensures we prioritize the last 24h, but fall back to 24-48h ago if needed
  return uniqueArticles.sort((a, b) => new Date(b.pubDate).getTime() - new Date(a.pubDate).getTime());
};

const parseRSS = (xmlText: string, topic: Topic): Article[] => {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(xmlText, "text/xml");
  const items = Array.from(xmlDoc.querySelectorAll("item, entry"));

  return items.map(item => {
    const title = item.querySelector("title")?.textContent || "No Title";
    // Atom uses link href, RSS uses link text content
    const link = item.querySelector("link")?.textContent || item.querySelector("link")?.getAttribute("href") || "";
    const description = item.querySelector("description")?.textContent || item.querySelector("summary")?.textContent || "";
    const pubDate = item.querySelector("pubDate")?.textContent || item.querySelector("published")?.textContent || new Date().toISOString();
    const source = item.querySelector("source")?.textContent || xmlDoc.querySelector("channel > title")?.textContent || "Unknown Source";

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