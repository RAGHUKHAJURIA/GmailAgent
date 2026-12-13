import type { Config } from '../../config/env.js';
import { AppError } from '../../errors/app.error.js';
import { gemini } from './gemini.client.js';
import { openAI } from './openai.client.js';

export function chatModel(config: Config) {
  if (config.LLM_PROVIDER === 'google') return gemini(config);
  if (!config.OPENAI_API_KEY)
    throw new AppError('OPENAI_NOT_CONFIGURED', 'Add OPENAI_API_KEY in backend/.env.', 503);
  return openAI(config);
}
