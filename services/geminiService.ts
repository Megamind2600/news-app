import { GoogleGenAI, Modality } from "@google/genai";
import { Article, SummarizedArticle } from '../types';
import { SIMILARITY_THRESHOLD, AUDIO_SAMPLE_RATE } from '../constants';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

// --- SUMMARIZATION ---

export const summarizeArticle = async (article: Article): Promise<string> => {
  try {
    const prompt = `
      Task: Summarize the following news article for an MBA executive brief.
      Constraint 1: The summary must be factual, neutral, and devoid of sensationalism.
      Constraint 2: No opinions, advice, or predictions.
      Constraint 3: Keep it under 50 words. Focus on the core business, political, or tech impact.
      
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

  const dateStr = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const outputAudioContext = new (window.AudioContext || (window as any).webkitAudioContext)({sampleRate: AUDIO_SAMPLE_RATE});
  
  // Group by topic
  const grouped = articles.reduce((acc, curr) => {
    (acc[curr.topic] = acc[curr.topic] || []).push(curr);
    return acc;
  }, {} as Record<string, SummarizedArticle[]>);

  // Break the script into chunks to avoid 500 API Errors with long context
  const textChunks: string[] = [];
  
  // Chunk 1: Intro
  textChunks.push(`Hello. This is your executive brief for ${dateStr}.`);

  // Chunk per topic
  Object.entries(grouped).forEach(([topic, items]) => {
    let topicText = `In ${topic}. `;
    items.forEach(item => {
      topicText += `${item.summary} `;
    });
    // Add a slight pause visually by separating chunks, but here we just push the text block
    textChunks.push(topicText);
  });

  // Chunk 3: Outro
  textChunks.push("That concludes today's brief. Have a productive day.");

  const audioBuffers: AudioBuffer[] = [];

  // Serial processing to ensure order and avoid rate limits
  for (const chunkText of textChunks) {
    // Skip empty chunks
    if (!chunkText.trim()) continue;

    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [{ parts: [{ text: chunkText }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (base64Audio) {
        const chunkBuffer = await decodeAudioData(
          decode(base64Audio),
          outputAudioContext,
          AUDIO_SAMPLE_RATE,
          1
        );
        audioBuffers.push(chunkBuffer);
      }
    } catch (e) {
      console.error("TTS Chunk Error:", e);
      // We continue to the next chunk so we don't fail the whole brief just because one part failed
    }
  }

  if (audioBuffers.length === 0) return null;

  return mergeBuffers(audioBuffers, outputAudioContext);
};

// --- HELPER FUNCTIONS FOR AUDIO ---

function mergeBuffers(buffers: AudioBuffer[], ctx: AudioContext): AudioBuffer {
  const totalLength = buffers.reduce((acc, b) => acc + b.length, 0);
  const result = ctx.createBuffer(1, totalLength, AUDIO_SAMPLE_RATE);
  const channelData = result.getChannelData(0);
  
  let offset = 0;
  for (const buffer of buffers) {
    channelData.set(buffer.getChannelData(0), offset);
    offset += buffer.length;
  }
  return result;
}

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