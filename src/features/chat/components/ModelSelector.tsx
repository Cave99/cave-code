'use client';

import { Check, ChevronDown } from 'lucide-react';
import { useState } from 'react';

// Pricing is per 1M tokens
export const MODELS = [
    {
        id: 'anthropic/claude-sonnet-4.5',
        name: 'Claude 3.5 Sonnet',
        displayName: 'Claude Sonnet 4.5',
        inputPrice: 3.00,
        outputPrice: 15.00,
        supportsReasoning: true
    },
    {
        id: 'anthropic/claude-3.5-sonnet:nitro',
        name: 'Claude 3.5 Sonnet (Nitro)',
        displayName: 'Claude 3.5 Sonnet (Nitro)',
        inputPrice: 3.00,
        outputPrice: 15.00,
        supportsReasoning: false
    },
    {
        id: 'openai/gpt-4o',
        name: 'GPT-4o',
        displayName: 'GPT-4o',
        inputPrice: 2.50,
        outputPrice: 10.00,
        supportsReasoning: false
    },
    {
        id: 'openai/gpt-oss-120b:exacto',
        name: 'GPT-OSS 120B',
        displayName: 'GPT-OSS 120B (Exacto)',
        inputPrice: 0.039,
        outputPrice: 0.19,
        supportsReasoning: true
    },
    {
        id: 'google/gemini-2.5-pro',
        name: 'Gemini 2.5 Pro',
        displayName: 'Gemini 2.5 Pro',
        inputPrice: 1.25,
        outputPrice: 10.00,
        supportsReasoning: false
    },
    {
        id: 'google/gemini-3-flash-preview',
        name: 'Gemini 3 Flash',
        displayName: 'Gemini 3 Flash Preview',
        inputPrice: 0.50,
        outputPrice: 3.00,
        supportsReasoning: true
    },
    {
        id: 'x-ai/grok-code-fast-1',
        name: 'Grok Code Fast',
        displayName: 'Grok Code Fast 1',
        inputPrice: 0.20,
        outputPrice: 1.50,
        supportsReasoning: true
    },
    {
        id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1',
        name: 'Llama 3.1 Nemotron',
        displayName: 'Llama 3.1 Nemotron Ultra',
        inputPrice: 0.60,
        outputPrice: 1.80,
        supportsReasoning: false
    },
    {
        id: 'moonshotai/kimi-k2-0905',
        name: 'Kimi K2 0905',
        displayName: 'Kimi K2 0905',
        inputPrice: 0.39,
        outputPrice: 1.90,
        supportsReasoning: false
    },
    {
        id: 'moonshotai/kimi-k2-thinking',
        name: 'Kimi K2 Thinking',
        displayName: 'Kimi K2 Thinking',
        inputPrice: 0.40,
        outputPrice: 1.75,
        supportsReasoning: false
    },
    {
        id: 'moonshotai/kimi-k2.5',
        name: 'Kimi K2.5',
        displayName: 'Kimi K2.5',
        inputPrice: 0.50,
        outputPrice: 2.50,
        supportsReasoning: true
    },
    {
        id: 'deepseek/deepseek-v3.2',
        name: 'DeepSeek V3.2',
        displayName: 'DeepSeek V3.2',
        inputPrice: 0.25,
        outputPrice: 0.38,
        supportsReasoning: true
    },
    {
        id: 'xiaomi/mimo-v2-flash:free',
        name: 'MiMo V2 Flash (Free)',
        displayName: 'MiMo V2 Flash',
        inputPrice: 0,
        outputPrice: 0,
        supportsReasoning: false
    },
    {
        id: 'meta-llama/llama-3.2-3b-instruct',
        name: 'Llama 3.2 3B Instruct',
        displayName: 'Llama 3.2 3B Instruct',
        inputPrice: 0.02,
        outputPrice: 0.02,
        supportsReasoning: false
    },
];

const MODEL_CATEGORIES = {
    'Recommended': ['anthropic/claude-sonnet-4.5', 'openai/gpt-4o', 'google/gemini-2.5-pro'],
    'Fast & Efficient': ['openai/gpt-oss-120b:exacto', 'google/gemini-3-flash-preview', 'x-ai/grok-code-fast-1'],
    'Open Source & Free': ['moonshotai/kimi-k2.5', 'moonshotai/kimi-k2-0905', 'deepseek/deepseek-v3.2', 'xiaomi/mimo-v2-flash:free']
};

interface ModelSelectorProps {
    selectedModel: string;
    onSelect: (modelId: string) => void;
}

export function ModelSelector({ selectedModel, onSelect }: ModelSelectorProps) {
    const [isOpen, setIsOpen] = useState(false);
    const currentModel = MODELS.find((m) => m.id === selectedModel) || MODELS[0];

    const getModelBadge = (model: typeof MODELS[0]) => {
        if (model.id.includes('claude') || model.id.includes('gpt-4')) return { text: 'Smart', color: 'bg-purple-500/10 text-purple-400 border-purple-500/20' };
        if (model.id.includes('flash') || model.id.includes('fast')) return { text: 'Fast', color: 'bg-green-500/10 text-green-400 border-green-500/20' };
        if (model.inputPrice === 0) return { text: 'Free', color: 'bg-blue-500/10 text-blue-400 border-blue-500/20' };
        return null;
    };

    return (
        <div className="relative">
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="group flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-muted hover:text-foreground bg-surface/50 hover:bg-surface border border-border rounded-lg transition-all duration-200"
            >
                <div className="w-2 h-2 rounded-full bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]" />
                {currentModel.displayName}
                <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${isOpen ? 'rotate-180' : 'group-hover:translate-y-0.5'}`} />
            </button>

            {isOpen && (
                <>
                    <div className="fixed inset-0 z-10" onClick={() => setIsOpen(false)} />
                    <div className="absolute bottom-full mb-2 left-0 w-[400px] max-h-[500px] bg-background/95 backdrop-blur-2xl border border-border rounded-xl shadow-2xl z-20 overflow-hidden flex flex-col animate-scale-in origin-bottom-left">

                        <div className="p-3 border-b border-border bg-surface/30">
                            <h3 className="text-xs font-semibold text-muted uppercase tracking-wider">Select Model</h3>
                        </div>

                        <div className="overflow-y-auto custom-scrollbar p-2">
                            {Object.entries(MODEL_CATEGORIES).map(([category, modelIds]) => (
                                <div key={category} className="mb-4 last:mb-0">
                                    <div className="px-2 py-1.5 text-[10px] font-bold text-blue-500/80 uppercase tracking-wider">
                                        {category}
                                    </div>
                                    <div className="space-y-1">
                                        {modelIds.map(id => {
                                            const model = MODELS.find(m => m.id === id);
                                            if (!model) return null;
                                            const badge = getModelBadge(model);

                                            return (
                                                <button
                                                    key={model.id}
                                                    onClick={() => {
                                                        onSelect(model.id);
                                                        setIsOpen(false);
                                                    }}
                                                    className={`group w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left transition-all duration-200 border border-transparent
                                                        ${model.id === selectedModel
                                                            ? 'bg-blue-600/10 border-blue-500/20'
                                                            : 'hover:bg-surface hover:border-border'
                                                        }`}
                                                >
                                                    <div className="flex flex-col gap-0.5">
                                                        <span className={`text-sm font-medium transition-colors ${model.id === selectedModel ? 'text-blue-400' : 'text-muted group-hover:text-foreground'}`}>
                                                            {model.displayName}
                                                        </span>
                                                        <div className="flex items-center gap-2 text-[10px] text-muted">
                                                            <span>${model.inputPrice}/M in</span>
                                                            <span className="w-0.5 h-0.5 bg-muted rounded-full" />
                                                            <span>${model.outputPrice}/M out</span>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-3">
                                                        {badge && (
                                                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${badge.color}`}>
                                                                {badge.text}
                                                            </span>
                                                        )}
                                                        {model.id === selectedModel && <Check className="w-4 h-4 text-blue-500" />}
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}

                            {/* Show remaining models in "Other" if needed, but for now filtering to curated list improves UX */}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
