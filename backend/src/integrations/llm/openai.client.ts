import { ChatOpenAI } from '@langchain/openai';
import type { Config } from '../../config/env.js';
import { AppError } from '../../errors/app.error.js';
export function openAI(config: Config) {
  if (!config.OPENAI_API_KEY)
    throw new AppError('OPENAI_NOT_CONFIGURED', 'Configure the OpenAI API key first', 503);
  return new ChatOpenAI({
    apiKey: config.OPENAI_API_KEY,
    model: config.OPENAI_MODEL,
    temperature: 0.2,
    maxTokens: 2500,
    maxRetries: 0,
    timeout: 45000,
  });
}
