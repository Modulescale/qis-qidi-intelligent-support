export interface LLMProvider { complete(input: { system: string; user: string }): Promise<string>; }
export interface EmbeddingProvider { embed(texts: string[]): Promise<number[][]>; }
export interface RerankerProvider { rerank(query: string, documents: Array<{ id: string; text: string }>): Promise<string[]>; }

export class DisabledLLMProvider implements LLMProvider {
  async complete(): Promise<string> { throw new Error('LLM_UNAVAILABLE: configure LLM_PROVIDER and OPENAI_API_KEY'); }
}
