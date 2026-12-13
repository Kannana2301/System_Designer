import { generateAIResponse, streamAIResponse } from "./index.js";
import { Project } from "../../models/Project.js";
import { Analysis } from "../../models/Analysis.js";
import { TechStack } from "../../models/TechStack.js";
import { Roadmap } from "../../models/Roadmap.js";
import { Architecture } from "../../models/Architecture.js";
import { Chat } from "../../models/Chat.js";

interface ProjectContext {
  project: {
    name: string;
    description: string;
    type: string;
    experienceLevel: string;
    progress: number;
  };
  analysis?: {
    summary: string;
    technicalComplexity: { level: string; reason: string };
    mainFeatures: string[];
    targetUsers: string[];
    functionalRequirements: string[];
    nonFunctionalRequirements: string[];
  };
  techStack?: {
    frontend: Array<{ name: string; description: string; reason: string; alternatives: string[] }>;
    backend: Array<{ name: string; description: string; reason: string; alternatives: string[] }>;
    database: Array<{ name: string; description: string; reason: string; alternatives: string[] }>;
    authentication: Array<{ name: string; description: string; reason: string; alternatives: string[] }>;
    otherServices: Array<{ name: string; description: string; reason: string; alternatives: string[] }>;
  };
  roadmap?: {
    phases: Array<{
      phaseNumber: number;
      title: string;
      description: string;
      difficulty: string;
      tasks: Array<{
        title: string;
        description: string;
        status: string;
        priority: string;
        estimatedHours: number;
        dependencies: string[];
      }>;
    }>;
    statistics: {
      totalTasks: number;
      completedTasks: number;
      inProgressTasks: number;
      notStartedTasks: number;
      blockedTasks: number;
      progress: number;
    };
  };
  architecture?: {
    nodes: Array<{ id: string; label: string; description: string; technology: string; category: string }>;
    edges: Array<{ source: string; target: string; label: string }>;
  };
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

async function buildProjectContext(projectId: string): Promise<ProjectContext> {
  const project = await Project.findById(projectId)
    .select("name description type experienceLevel progress analysisId techStackId roadmapId architectureId")
    .lean();
  if (!project) {
    throw new Error("Project not found");
  }

  const context: ProjectContext = {
    project: {
      name: project.name,
      description: project.description,
      type: project.type,
      experienceLevel: project.experienceLevel,
      progress: project.progress,
    },
  };

  // Fetch all related documents concurrently instead of four sequential round
  // trips before the model request even starts. Only the fields used in the
  // prompt are loaded to keep the response small.
  const [analysis, techStack, roadmap, architecture] = await Promise.all([
    project.analysisId
      ? Analysis.findById(project.analysisId)
          .select("summary technicalComplexity mainFeatures targetUsers functionalRequirements nonFunctionalRequirements")
          .lean()
      : null,
    project.techStackId
      ? TechStack.findById(project.techStackId)
          .select("frontend.name frontend.reason backend.name backend.reason database.name database.reason authentication.name authentication.reason otherServices.name otherServices.reason")
          .lean()
      : null,
    project.roadmapId
      ? Roadmap.findById(project.roadmapId)
          .select("phases.phaseNumber phases.title phases.difficulty phases.tasks.status phases.tasks.title statistics")
          .lean()
      : null,
    project.architectureId
      ? Architecture.findById(project.architectureId)
          .select("nodes.id nodes.label nodes.category nodes.technology edges.source edges.target edges.label")
          .lean()
      : null,
  ]);

  if (analysis) {
    context.analysis = {
      summary: analysis.summary,
      technicalComplexity: analysis.technicalComplexity,
      mainFeatures: analysis.mainFeatures,
      targetUsers: analysis.targetUsers,
      functionalRequirements: analysis.functionalRequirements,
      nonFunctionalRequirements: analysis.nonFunctionalRequirements,
    };
  }

  if (techStack) {
    context.techStack = {
      frontend: techStack.frontend,
      backend: techStack.backend,
      database: techStack.database,
      authentication: techStack.authentication,
      otherServices: techStack.otherServices,
    };
  }

  if (roadmap) {
    context.roadmap = {
      phases: roadmap.phases,
      statistics: roadmap.statistics,
    };
  }

  if (architecture) {
    context.architecture = {
      nodes: architecture.nodes.map((n) => ({
        id: n.id,
        label: n.label,
        description: n.description,
        technology: n.technology,
        category: n.category,
      })),
      edges: architecture.edges.map((e) => ({
        source: e.source,
        target: e.target,
        label: e.label,
      })),
    };
  }

  return context;
}

const clip = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, max)}...` : value;

const clipList = (items: string[], max: number): string =>
  items.slice(0, max).join(", ");

function buildSystemPrompt(context: ProjectContext): string {
  const parts: string[] = [
    "You are the AI project assistant for this specific project.",
    "Answer ONLY from the project context below and reference specific names from it.",
    "Be concise (2-4 sentences) and actionable. If the context lacks the answer, say: \"I don't have that information in the project context.\"",
    "",
    "=== PROJECT ===",
    `Name: ${context.project.name}`,
    `Description: ${clip(context.project.description, 600)}`,
    `Type: ${context.project.type}`,
    `Experience Level: ${context.project.experienceLevel}`,
    `Progress: ${context.project.progress}%`,
  ];

  // Add a clear marker for where context starts
  parts.push("", "=== PROJECT CONTEXT STARTS HERE ===");

  if (context.analysis) {
    parts.push(
      "",
      "=== ANALYSIS ===",
      `Summary: ${clip(context.analysis.summary, 600)}`,
      `Technical Complexity: ${context.analysis.technicalComplexity.level} - ${clip(context.analysis.technicalComplexity.reason, 200)}`,
      `Main Features: ${clipList(context.analysis.mainFeatures, 6) || "None"}`,
      `Target Users: ${clipList(context.analysis.targetUsers, 4) || "None"}`,
      `Functional Requirements: ${clipList(context.analysis.functionalRequirements, 8) || "None"}`,
      `Non-Functional Requirements: ${clipList(context.analysis.nonFunctionalRequirements, 5) || "None"}`,
    );
  }

  if (context.techStack) {
    const summary = (
      items: Array<{ name: string; reason: string }>
    ): string =>
      items
        .map((t) => `${t.name} (${clip(t.reason, 100)})`)
        .join(", ");

    const techParts: string[] = [];
    if (context.techStack.frontend.length) {
      techParts.push(`Frontend: ${summary(context.techStack.frontend)}`);
    }
    if (context.techStack.backend.length) {
      techParts.push(`Backend: ${summary(context.techStack.backend)}`);
    }
    if (context.techStack.database.length) {
      techParts.push(`Database: ${summary(context.techStack.database)}`);
    }
    if (context.techStack.authentication.length) {
      techParts.push(`Auth: ${summary(context.techStack.authentication)}`);
    }
    if (context.techStack.otherServices.length) {
      techParts.push(`Other: ${summary(context.techStack.otherServices)}`);
    }
    if (techParts.length) {
      parts.push("", "=== TECH STACK ===", ...techParts);
    }
  }

  if (context.roadmap) {
    const phasesSummary = context.roadmap.phases
      .slice(0, 8)
      .map((p) => {
        const completed = p.tasks.filter((t) => t.status === "completed").length;
        const total = p.tasks.length;
        return `Phase ${p.phaseNumber}: ${p.title} (${completed}/${total} tasks ${p.difficulty})`;
      })
      .join("\n");

    parts.push(
      "",
      "=== ROADMAP ===",
      `Overall Progress: ${context.roadmap.statistics.progress}%`,
      `Total Tasks: ${context.roadmap.statistics.totalTasks}`,
      `Completed: ${context.roadmap.statistics.completedTasks}, In Progress: ${context.roadmap.statistics.inProgressTasks}, Not Started: ${context.roadmap.statistics.notStartedTasks}, Blocked: ${context.roadmap.statistics.blockedTasks}`,
      "",
      "Phases:",
      phasesSummary,
    );
  }

  if (context.architecture) {
    const nodesSummary = context.architecture.nodes
      .slice(0, 14)
      .map((n) => `${n.label} (${n.category}: ${n.technology})`)
      .join(", ");
    const edgesSummary = context.architecture.edges
      .slice(0, 20)
      .map((e) => `${e.source} -> ${e.target} (${e.label})`)
      .join(", ");

    parts.push(
      "",
      "=== ARCHITECTURE ===",
      `Components: ${nodesSummary}`,
      `Connections: ${edgesSummary}`,
    );
  }

  parts.push("", "=== PROJECT CONTEXT ENDS HERE ===", "");

  parts.push(
    "",
    "=== RULES ===",
    "Use exact technology, task, and component names from the context.",
    "For next steps, prefer not_started/in_progress roadmap tasks and respect dependencies.",
    "For architecture or tech questions, cite the actual nodes, edges, technologies, and reasons.",
    "Never invent project details.",
  );

  return parts.join("\n");
}

async function getRecentChatHistory(projectId: string, userId: string, limit = 4): Promise<ChatMessage[]> {
  const chat = await Chat.findOne({ projectId, userId }).select("messages").lean();
  if (!chat || !chat.messages?.length) {
    return [];
  }
  const recent = chat.messages.slice(-limit);
  return recent.map((m) => ({ role: m.role, content: clip(m.content, 1200) }));
}

async function buildChatMessages(
  projectId: string,
  userId: string,
  userMessage: string
) {
  const [context, history] = await Promise.all([
    buildProjectContext(projectId),
    getRecentChatHistory(projectId, userId),
  ]);

  return [
    { role: "system" as const, content: buildSystemPrompt(context) },
    ...history,
    { role: "user" as const, content: userMessage },
  ];
}

function cleanChatResponse(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "")
    .trim();
}

async function persistChatExchange(
  projectId: string,
  userId: string,
  userMessage: string,
  aiResponse: string
) {
  let chat = await Chat.findOne({ projectId, userId });
  if (!chat) {
    chat = new Chat({ projectId, userId, messages: [] });
  }

  chat.messages.push(
    { role: "user", content: userMessage, timestamp: new Date() },
    { role: "assistant", content: aiResponse, timestamp: new Date() }
  );

  await chat.save();
  return chat;
}

export async function sendMessage(
  projectId: string,
  userId: string,
  userMessage: string
): Promise<{ response: string; chat: any }> {
  const messages = await buildChatMessages(projectId, userId, userMessage);

  const aiResponse = cleanChatResponse(
    await generateAIResponse(messages, {
      maxOutputTokens: 800,
      temperature: 0.4,
      timeoutMs: 45_000,
    })
  );

  if (!aiResponse) {
    throw new Error("AI service returned an empty response");
  }

  const chat = await persistChatExchange(
    projectId,
    userId,
    userMessage,
    aiResponse
  );

  return { response: aiResponse, chat };
}

export async function* streamMessage(
  projectId: string,
  userId: string,
  userMessage: string
): AsyncGenerator<string> {
  const messages = await buildChatMessages(projectId, userId, userMessage);
  const options = {
    maxOutputTokens: 800,
    temperature: 0.4,
    timeoutMs: 45_000,
  };

  let fullResponse = "";

  try {
    for await (const chunk of streamAIResponse(messages, options)) {
      fullResponse += chunk;
      yield chunk;
    }
  } catch (error) {
    // If the stream failed before producing any text (model unavailable,
    // unsupported streaming, transient network error), fall back to a single
    // completion so the user still gets an answer instead of an empty bubble.
    if (fullResponse.trim()) throw error;

    console.warn(
      "[Chat] streaming failed before first token; falling back to completion:",
      (error as Error)?.message || error
    );

    fullResponse = await generateAIResponse(messages, options);
    if (fullResponse) yield fullResponse;
  }

  const aiResponse = cleanChatResponse(fullResponse);
  if (!aiResponse) {
    throw new Error("AI service returned an empty response");
  }

  await persistChatExchange(projectId, userId, userMessage, aiResponse);
}

export async function getChatHistory(projectId: string, userId: string): Promise<ChatMessage[]> {
  const chat = await Chat.findOne({ projectId, userId }).lean();
  return chat?.messages || [];
}

export async function clearChatHistory(projectId: string, userId: string): Promise<void> {
  await Chat.deleteOne({ projectId, userId });
}