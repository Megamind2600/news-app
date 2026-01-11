import { GoogleGenAI, Modality } from "@google/genai";
import { Article, SummarizedArticle } from '../types';
import { SIMILARITY_THRESHOLD, AUDIO_SAMPLE_RATE } from '../constants';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

// --- SUMMARIZATION ---

export const summarizeArticle = async (article: Article): Promise<string> => {
  try {
    const prompt = `
      Task: Create a comprehensive summary of the following news article for an MBA executive brief.
      Constraint 1: The summary must be factual, neutral, and professional.
      Constraint 2: No opinions, advice, or predictions.
      Constraint 3: Target length is approximately 100-150 words. Elaborate on the business implications, market impact, and key stakeholders mentioned in the text.
      Constraint 4: If the provided context is too short to support a 100-word summary, summarize the available information concisely without inventing details.
      
      Title: ${article.title}
      Source: ${article.source}
      Context: ${article.description}
    `;

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
    });

    return response.text || "";
  } catch (e) {
    console.error("Summarization error", e);
    return "";
  }
};

// --- HALLUCINATION CHECK (EMBEDDINGS) ---

export const verifySummary = async (originalText: string, summaryText: string): Promise<{ score: number, isVerified: boolean }> => {
  try {
    const model = 'text-embedding-004';
    
    // Truncate to avoid token limits
    const cleanOriginal = (originalText || "").slice(0, 2048);
    const cleanSummary = (summaryText || "").slice(0, 2048);
    
    // Use Promise.all with individual embedContent calls
    // Note: The property must be 'contents' (plural), not 'content'
    const [originalResp, summaryResp] = await Promise.all([
      ai.models.embedContent({ 
        model, 
        contents: { parts: [{ text: cleanOriginal }] } 
      }),
      ai.models.embedContent({ 
        model, 
        contents: { parts: [{ text: cleanSummary }] } 
      }),
    ]);

    // Fixed: 'embedding' property does not exist on EmbedContentResponse, using 'embeddings' array.
    const vecA = originalResp.embeddings?.[0]?.values;
    const vecB = summaryResp.embeddings?.[0]?.values;

    if (!vecA || !vecB) {
      console.warn("Missing embeddings in response", { originalResp, summaryResp });
      return { score: 0, isVerified: false };
    }

    const score = cosineSimilarity(vecA, vecB);
    return {
      score,
      isVerified: score >= SIMILARITY_THRESHOLD
    };

  } catch (e) {
    console.error("Verification error", e);
    // If embedding fails, we default to conservative skip
    return { score: 0, isVerified: false };
  }
};

const cosineSimilarity = (vecA: number[], vecB: number[]): number => {
  const dotProduct = vecA.reduce((acc, val, i) => acc + val * vecB[i], 0);
  const magA = Math.sqrt(vecA.reduce((acc, val) => acc + val * val, 0));
  const magB = Math.sqrt(vecB.reduce((acc, val) => acc + val * val, 0));
  return dotProduct / (magA * magB);
};

// --- AUDIO GENERATION (TTS) ---

export const generateAudioBrief = async (articles: SummarizedArticle[]): Promise<AudioBuffer | null> => {
  if (articles.length === 0) return null;

  // Construct the full script
  const dateStr = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  
  let script = `Good morning. This is your executive brief for ${dateStr}. \n\n`;
  
  // Group by topic
  const grouped = articles.reduce((acc, curr) => {
    (acc[curr.topic] = acc[curr.topic] || []).push(curr);
    return acc;
  }, {} as Record<string, SummarizedArticle[]>);

  Object.entries(grouped).forEach(([topic, items]) => {
    script += `In ${topic}: \n`;
    items.forEach(item => {
      script += `${item.summary}\n\n`;
    });
    script += "\n";
  });

  script += "That concludes today's brief. Have a productive day.";

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text: script }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' }, // 'Kore' is a good calm voice
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) throw new Error("No audio data returned");

    const outputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({sampleRate: AUDIO_SAMPLE_RATE});
    const audioBuffer = await decodeAudioData(
      decode(base64Audio),
      outputAudioContext,
      AUDIO_SAMPLE_RATE,
      1
    );

    return audioBuffer;

  } catch (e) {
    console.error("TTS Generation Error", e);
    return null;
  }
};

// --- HELPER FUNCTIONS FOR AUDIO ---

function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number,
  numChannels: number,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}