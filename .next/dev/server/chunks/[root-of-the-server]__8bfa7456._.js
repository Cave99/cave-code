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
"[project]/src/app/api/generate-title/route.ts [app-route] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "POST",
    ()=>POST
]);
// Using a fast, cheap model for title generation
// Note: gpt-oss-120b is a reasoning model that uses ~40-80 tokens for internal reasoning
// before generating output, so we need extra headroom
const TITLE_MODEL = 'openai/gpt-oss-120b:exacto';
async function POST(request) {
    try {
        const { message } = await request.json();
        if (!message) {
            return Response.json({
                error: 'Missing message'
            }, {
                status: 400
            });
        }
        const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`
            },
            body: JSON.stringify({
                model: TITLE_MODEL,
                messages: [
                    {
                        role: 'system',
                        content: 'You are a title generator. Respond with ONLY a short title (2-5 words) that summarizes the user\'s message. No explanations, no formatting, no markdown, no quotes - just the plain title text.'
                    },
                    {
                        role: 'user',
                        content: message.substring(0, 300)
                    }
                ],
                // Reasoning models need ~60-100 tokens for thinking, plus tokens for output
                // 150 gives reliable headroom for both
                max_tokens: 150,
                temperature: 0.5
            })
        });
        if (!response.ok) {
            const errorText = await response.text();
            console.error('[generate-title] OpenRouter error:', errorText);
            return Response.json({
                title: null
            }, {
                status: 200
            });
        }
        const data = await response.json();
        // Extract title from content
        let title = data.choices?.[0]?.message?.content?.trim() || null;
        if (title) {
            // Clean up: take first line only, remove quotes/markdown
            title = title.split('\n')[0].trim();
            title = title.replace(/^[#*\-"'`]+|[#*\-"'`]+$/g, '').trim();
            // Remove any "Title:" prefix if present
            title = title.replace(/^(Title|Chat|Topic):\s*/i, '').trim();
            // Validate: should be 2-10 words and reasonable length
            const wordCount = title.split(/\s+/).length;
            if (title.length < 2 || title.length > 100 || wordCount > 10) {
                console.warn('[generate-title] Title failed validation:', {
                    title,
                    wordCount
                });
                title = null;
            }
        }
        return Response.json({
            title
        });
    } catch (error) {
        console.error('[generate-title] Title generation error:', error);
        return Response.json({
            title: null
        }, {
            status: 200
        });
    }
}
}),
];

//# sourceMappingURL=%5Broot-of-the-server%5D__8bfa7456._.js.map