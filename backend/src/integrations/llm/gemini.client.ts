import { ChatGoogle } from '@langchain/google/node';
import type { Config } from '../../config/env.js';
import { AppError } from '../../errors/app.error.js';

export function gemini(config: Config) {
  if (!config.GEMINI_API_KEY)
    throw new AppError(
      'GEMINI_NOT_CONFIGURED',
      'Add your Gemini API key as GEMINI_API_KEY in backend/.env, then restart the backend.',
      503,
    );
  return new ChatGoogle({
    apiKey: config.GEMINI_API_KEY,
    model: config.GEMINI_MODEL,
    apiHandler: 'interactions',
    temperature: 0.2,
    maxOutputTokens: 2500,
    thinkingLevel: 'low',
    maxRetries: 0,
  });
}
