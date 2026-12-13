import type { AgentGateway, AgentInput } from '../agents/agent.types.js';
export class AgentService {
  constructor(private agent: AgentGateway) {}
  run(input: AgentInput) {
    return this.agent.run(input);
  }
}
