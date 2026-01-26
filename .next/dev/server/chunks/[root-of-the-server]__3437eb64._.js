module.exports = [
"[externals]/next/dist/compiled/next-server/app-route-turbo.runtime.dev.js [external] (next/dist/compiled/next-server/app-route-turbo.runtime.dev.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/compiled/next-server/app-route-turbo.runtime.dev.js", () => require("next/dist/compiled/next-server/app-route-turbo.runtime.dev.js"));

module.exports = mod;
}),
"[externals]/next/dist/compiled/@opentelemetry/api [external] (next/dist/compiled/@opentelemetry/api, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/compiled/@opentelemetry/api", () => require("next/dist/compiled/@opentelemetry/api"));

module.exports = mod;
}),
"[externals]/next/dist/compiled/next-server/app-page-turbo.runtime.dev.js [external] (next/dist/compiled/next-server/app-page-turbo.runtime.dev.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/compiled/next-server/app-page-turbo.runtime.dev.js", () => require("next/dist/compiled/next-server/app-page-turbo.runtime.dev.js"));

module.exports = mod;
}),
"[externals]/next/dist/server/app-render/work-unit-async-storage.external.js [external] (next/dist/server/app-render/work-unit-async-storage.external.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/server/app-render/work-unit-async-storage.external.js", () => require("next/dist/server/app-render/work-unit-async-storage.external.js"));

module.exports = mod;
}),
"[externals]/next/dist/server/app-render/work-async-storage.external.js [external] (next/dist/server/app-render/work-async-storage.external.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/server/app-render/work-async-storage.external.js", () => require("next/dist/server/app-render/work-async-storage.external.js"));

module.exports = mod;
}),
"[externals]/next/dist/shared/lib/no-fallback-error.external.js [external] (next/dist/shared/lib/no-fallback-error.external.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/shared/lib/no-fallback-error.external.js", () => require("next/dist/shared/lib/no-fallback-error.external.js"));

module.exports = mod;
}),
"[externals]/next/dist/server/app-render/after-task-async-storage.external.js [external] (next/dist/server/app-render/after-task-async-storage.external.js, cjs)", ((__turbopack_context__, module, exports) => {

const mod = __turbopack_context__.x("next/dist/server/app-render/after-task-async-storage.external.js", () => require("next/dist/server/app-render/after-task-async-storage.external.js"));

module.exports = mod;
}),
"[project]/src/app/api/projects/ai-generate/route.ts [app-route] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "POST",
    ()=>POST
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/next/server.js [app-route] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$openai$2f$index$2e$mjs__$5b$app$2d$route$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/node_modules/openai/index.mjs [app-route] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$openai$2f$client$2e$mjs__$5b$app$2d$route$5d$__$28$ecmascript$29$__$3c$export__OpenAI__as__default$3e$__ = __turbopack_context__.i("[project]/node_modules/openai/client.mjs [app-route] (ecmascript) <export OpenAI as default>");
;
;
const openai = new __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$openai$2f$client$2e$mjs__$5b$app$2d$route$5d$__$28$ecmascript$29$__$3c$export__OpenAI__as__default$3e$__["default"]({
    apiKey: process.env.OPENROUTER_API_KEY || process.env.OPENAI_API_KEY,
    baseURL: 'https://openrouter.ai/api/v1'
});
async function POST(req) {
    try {
        const { projectId, naturalLanguage, context, phase = 'generate', answers, numTasks, questions } = await req.json();
        if (!naturalLanguage || !naturalLanguage.trim()) {
            return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
                error: 'No description provided'
            }, {
                status: 400
            });
        }
        if (phase === 'analyze') {
            const systemPrompt = `You are an expert project manager. Your goal is to understand the user's project requirements to effectively plan tasks.
            
            Based on the user's initial project description, generate 3 specific, clarifying questions that will help you better understand the scope, technical requirements, or priorities.

            IMPORTANT:
            - Avoid generic questions like "What is the timeline?" or "What is the budget?" unless clearly relevant.
            - Ask about specific features, user roles, technical constraints, or preferences.
            - If the request is simple, ask about implementation details or design choices.
            
            Output ONLY a JSON object with this structure:
            {
                "questions": [
                    "Question 1",
                    "Question 2",
                    "Question 3"
                ]
            }`;
            let userMessage = `Project Goal: "${naturalLanguage}"`;
            if (context?.project) {
                userMessage += `\nProject Name: ${context.project.name}`;
                if (context.project.description) userMessage += `\nProject Description: ${context.project.description}`;
            }
            const response = await openai.chat.completions.create({
                model: 'deepseek/deepseek-chat',
                messages: [
                    {
                        role: 'system',
                        content: systemPrompt
                    },
                    {
                        role: 'user',
                        content: userMessage
                    }
                ],
                temperature: 0.7,
                max_tokens: 500
            });
            const content = response.choices?.[0]?.message?.content;
            if (!content) throw new Error('No response from AI');
            const cleanContent = content.replace(/```json\n?|\n?```/g, '').trim();
            const parsed = JSON.parse(cleanContent);
            return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
                questions: parsed.questions
            });
        }
        // Generate Phase
        const systemPrompt = `You are a project management assistant. Your job is to break down project descriptions into actionable tasks, milestones, and subtasks.

Output ONLY a JSON object with this structure:
{
  "milestone": {
    "name": "Name for the milestone/phase",
    "description": "Brief description of this phase"
  },
  "tasks": [
    {
      "title": "Task title",
      "description": "Optional detailed description",
      "priority": "low|medium|high|urgent",
      "subtasks": [
        {
          "title": "Subtask title",
          "priority": "low|medium|high|urgent"
        }
      ]
    }
  ]
}

Guidelines:
- Generate approximately ${numTasks || 5} high-quality tasks
- Break down complex work into manageable tasks
- Set realistic priorities based on task importance
- Include subtasks for tasks that have multiple steps
- Group related tasks under a meaningful milestone
- Output valid JSON only, no markdown formatting`;
        let userMessage = `Project context: "${naturalLanguage}". Break this down into tasks, milestones, and subtasks.`;
        if (questions && answers && questions.length === answers.length) {
            userMessage += `\n\nAdditional Context from Q&A:\n`;
            questions.forEach((q, i)=>{
                userMessage += `Q: ${q}\nA: ${answers[i]}\n`;
            });
        }
        if (context) {
            userMessage += `\n\nContext Information:`;
            if (context.project) {
                userMessage += `\nProject: ${context.project.name}`;
                if (context.project.description) userMessage += `\nDescription: ${context.project.description}`;
            }
            if (context.milestones && context.milestones.length > 0) {
                userMessage += `\n\nExisting Milestones:\n${context.milestones.map((m)=>`- ${m.name} (${m.status})`).join('\n')}`;
            }
            if (context.recentTasks && context.recentTasks.length > 0) {
                userMessage += `\n\nRecent Tasks:\n${context.recentTasks.map((t)=>`- [${t.status}] ${t.title}`).join('\n')}`;
            }
        }
        const response = await openai.chat.completions.create({
            model: 'deepseek/deepseek-chat',
            messages: [
                {
                    role: 'system',
                    content: systemPrompt
                },
                {
                    role: 'user',
                    content: userMessage
                }
            ],
            temperature: 0.3,
            max_tokens: 2000
        });
        const content = response.choices?.[0]?.message?.content;
        if (!content) {
            return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
                error: 'No response from AI'
            }, {
                status: 500
            });
        }
        // Parse the JSON response
        let parsed;
        try {
            // Clean up any markdown code blocks
            const cleanContent = content.replace(/```json\n?|\n?```/g, '').trim();
            parsed = JSON.parse(cleanContent);
        } catch (e) {
            console.error('Failed to parse AI response:', content);
            return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
                error: 'Invalid AI response format'
            }, {
                status: 500
            });
        }
        // Validate the structure
        if (!parsed.milestone || !parsed.tasks || !Array.isArray(parsed.tasks)) {
            return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
                error: 'Invalid response structure from AI'
            }, {
                status: 500
            });
        }
        // Return structured data for Convex to consume
        return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
            milestone: parsed.milestone,
            tasks: parsed.tasks
        });
    } catch (error) {
        console.error('AI generation error:', error);
        return __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f$next$2f$server$2e$js__$5b$app$2d$route$5d$__$28$ecmascript$29$__["NextResponse"].json({
            error: error.message || 'Internal server error'
        }, {
            status: 500
        });
    }
}
}),
];

//# sourceMappingURL=%5Broot-of-the-server%5D__3437eb64._.js.map