import { generateAIResponse, streamAIResponse } from "./index.js";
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
  const project = await (await import("../../models/Project.js")).Project.findById(projectId).lean();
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
  // trips before the model request even starts.
  const [analysis, techStack, roadmap, architecture] = await Promise.all([
    project.analysisId ? Analysis.findById(project.analysisId).lean() : null,
    project.techStackId ? TechStack.findById(project.techStackId).lean() : null,
    project.roadmapId ? Roadmap.findById(project.roadmapId).lean() : null,
    project.architectureId
      ? Architecture.findById(project.architectureId).lean()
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

function buildSystemPrompt(context: ProjectContext): string {
  const parts: string[] = [
    "You are an expert AI project assistant for a specific software development project.",
    "You have full access to the project's context including its analysis, tech stack, roadmap, tasks, and architecture.",
    "CRITICAL: You MUST answer EVERY question using ONLY the provided project context below.",
    "If the context doesn't contain relevant information for a question, explicitly state: 'I don't have that information in the project context.'",
    "Never give generic advice - always reference specific project details.",
    "Be concise and actionable.",
    "",
    "=== PROJECT ===",
    `Name: ${context.project.name}`,
    `Description: ${context.project.description}`,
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
      `Summary: ${context.analysis.summary}`,
      `Technical Complexity: ${context.analysis.technicalComplexity.level} - ${context.analysis.technicalComplexity.reason}`,
      `Main Features: ${context.analysis.mainFeatures.join(", ") || "None"}`,
      `Target Users: ${context.analysis.targetUsers.join(", ") || "None"}`,
      `Functional Requirements: ${context.analysis.functionalRequirements.join(", ") || "None"}`,
      `Non-Functional Requirements: ${context.analysis.nonFunctionalRequirements.join(", ") || "None"}`,
    );
  }

  if (context.techStack) {
    const techParts: string[] = [];
    if (context.techStack.frontend.length) {
      techParts.push(
        `Frontend: ${context.techStack.frontend.map((t) => `${t.name} (${t.reason})`).join(", ")}`
      );
    }
    if (context.techStack.backend.length) {
      techParts.push(
        `Backend: ${context.techStack.backend.map((t) => `${t.name} (${t.reason})`).join(", ")}`
      );
    }
    if (context.techStack.database.length) {
      techParts.push(
        `Database: ${context.techStack.database.map((t) => `${t.name} (${t.reason})`).join(", ")}`
      );
    }
    if (context.techStack.authentication.length) {
      techParts.push(
        `Auth: ${context.techStack.authentication.map((t) => `${t.name} (${t.reason})`).join(", ")}`
      );
    }
    if (context.techStack.otherServices.length) {
      techParts.push(
        `Other: ${context.techStack.otherServices.map((t) => `${t.name} (${t.reason})`).join(", ")}`
      );
    }
    if (techParts.length) {
      parts.push("", "=== TECH STACK ===", ...techParts);
    }
  }

  if (context.roadmap) {
    const phasesSummary = context.roadmap.phases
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
      .map((n) => `${n.label} (${n.category}: ${n.technology})`)
      .join(", ");
    const edgesSummary = context.architecture.edges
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
    "=== INSTRUCTIONS (MANDATORY) ===",
    "1. Answer EVERY question using ONLY the project context above (between CONTEXT STARTS/ENDS markers).",
    "2. Reference SPECIFIC details: tech names, task titles, component names, edge labels from the context.",
    "3. If asked about tech choices, QUOTE the reasoning from the TECH STACK section.",
    "4. If asked about next steps, check ROADMAP tasks that are not_started/in_progress and their dependencies.",
    "5. If asked about architecture, LIST actual nodes and connections from the ARCHITECTURE section.",
    "6. If asked about tech stack, LIST the actual technologies from the TECH STACK section with their reasons.",
    "7. If the context lacks information for a question, say: 'I don't have that information in the project context.'",
    "8. NEVER give generic advice - ALWAYS use the specific project context.",
    "9. Be concise - 2-4 sentences max unless detail is requested.",
    "10. If you don't know the answer from context, say so - DO NOT HALLUCINATE.",
  );

  return parts.join("\n");
}

async function getRecentChatHistory(projectId: string, userId: string, limit = 6): Promise<ChatMessage[]> {
  const chat = await Chat.findOne({ projectId, userId }).lean();
  if (!chat || !chat.messages?.length) {
    return [];
  }
  const recent = chat.messages.slice(-limit);
  return recent.map((m) => ({ role: m.role, content: m.content }));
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
      maxOutputTokens: 1200,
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
    maxOutputTokens: 1200,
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