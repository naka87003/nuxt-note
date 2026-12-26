import { getAuthenticatedUserId } from "~~/server/utils/auth";
import {
  agentTokenSelect,
  privateAgentResponse,
} from "~~/server/utils/agent-auth";
import { getPrisma } from "~~/server/utils/prisma";

export default defineEventHandler(async (event) => {
  privateAgentResponse(event);
  const userId = await getAuthenticatedUserId(event);

  return getPrisma()
    .orm.public.AgentToken.where({ userId })
    .select(...agentTokenSelect)
    .orderBy([(row) => row.createdAt.desc(), (row) => row.id.asc()])
    .all();
});
