import { NextRequest } from 'next/server';
import { createChatStream } from '@/shared/lib/ai/client';
import { AIRequest, Message } from '@/shared/lib/ai/types';

export interface NotesAIAssistRequest {
    noteContent: string;
    selectedText: string;
    userPrompt: string;
    model?: string;
}

export async function POST(req: NextRequest) {
    try {
        const { noteContent, selectedText, userPrompt, model } = await req.json() as NotesAIAssistRequest;

        if (!noteContent || typeof noteContent !== 'string') {
            return new Response('Invalid note content', { status: 400 });
        }

        if (!userPrompt || typeof userPrompt !== 'string') {
            return new Response('Invalid user prompt', { status: 400 });
        }

        // Build the system prompt with context
        const systemPrompt = `You are an AI writing assistant integrated into a notes application. 
Your task is to help the user write and edit their notes based on their instructions.

Guidelines:
- Respond with ONLY the text that should be inserted or used to replace the selection
- Do not wrap your response in quotes or markdown code blocks unless specifically requested
- Be concise and direct in your output
- Match the tone and style of the existing note content
- If the user asks for modifications to selected text, provide the modified version
- If the user asks for new content, generate appropriate text that fits the context

Current note context:
${noteContent.slice(0, 2000)}${noteContent.length > 2000 ? '...' : ''}

${selectedText ? `Selected text (for reference): "${selectedText}"` : 'No text is currently selected.'}`;

        const messages: Message[] = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
        ];

        const aiRequest: AIRequest = {
            messages,
            model: model || 'deepseek/deepseek-v3.2',
            temperature: 0.7,
        };

        const stream = await createChatStream(aiRequest);

        return new Response(stream, {
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                'X-Accel-Buffering': 'no',
            },
        });

    } catch (error: any) {
        console.error('Notes AI Assist API Error:', error);
        return new Response(error.message || 'Internal Server Error', { status: 500 });
    }
}
