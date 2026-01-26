'use client';

import { X, Cpu, Palette, MessageSquare, User, Check, Brain } from 'lucide-react';
import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MODELS } from '@/features/chat/components/ModelSelector';
import { UserSettings, Theme } from '@/features/settings/hooks/useSettings';
import { AITaskContextTab } from './AITaskContextTab';

const MODEL_CATEGORIES = {
    'Recommended': ['anthropic/claude-sonnet-4.5', 'openai/gpt-4o', 'google/gemini-2.5-pro'],
    'Fast & Efficient': ['openai/gpt-oss-120b:exacto', 'google/gemini-3-flash-preview', 'x-ai/grok-code-fast-1'],
    'Open Source & Free': ['moonshotai/kimi-k2-0905', 'deepseek/deepseek-v3.2', 'xiaomi/mimo-v2-flash:free']
};

const RESPONSE_STYLES = [
    { value: 'concise', label: 'Concise', description: 'Brief, to-the-point answers' },
    { value: 'detailed', label: 'Detailed', description: 'Comprehensive explanations' },
    { value: 'casual', label: 'Casual', description: 'Friendly, conversational tone' },
    { value: 'formal', label: 'Formal', description: 'Professional, structured responses' },
];

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    settings: UserSettings;
    onUpdateSettings: (updates: Partial<UserSettings>) => void;
}

type Tab = 'model' | 'theme' | 'prompt' | 'profile' | 'aiContext';

export function SettingsModal({ isOpen, onClose, settings, onUpdateSettings }: SettingsModalProps) {
    const [activeTab, setActiveTab] = useState<Tab>('model');
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!isOpen || !mounted) return null;

    // Provide safe defaults for all settings properties
    const safeSettings = {
        defaultModel: settings?.defaultModel ?? undefined,
        theme: settings?.theme ?? 'system' as Theme,
        systemPrompt: settings?.systemPrompt ?? '',
        userName: settings?.userName ?? '',
        userProfession: settings?.userProfession ?? '',
        responseStyle: settings?.responseStyle ?? undefined,
    };

    const tabs = [
        { id: 'model' as Tab, label: 'Model', icon: Cpu },
        { id: 'theme' as Tab, label: 'Theme', icon: Palette },
        { id: 'prompt' as Tab, label: 'System Prompt', icon: MessageSquare },
        { id: 'aiContext' as Tab, label: 'AI Context', icon: Brain },
        { id: 'profile' as Tab, label: 'Profile', icon: User },
    ];

    return createPortal(
        <>
            {/* Backdrop */}
            <div
                className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50"
                onClick={onClose}
            />

            {/* Modal */}
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div
                    className="w-full max-w-2xl max-h-[85vh] bg-background/95 backdrop-blur-xl border border-border rounded-2xl shadow-2xl overflow-hidden animate-scale-in"
                    onClick={(e) => e.stopPropagation()}
                >
                    {/* Header */}
                    <div className="flex items-center justify-between px-6 py-4 border-b border-border">
                        <h2 className="text-lg font-semibold text-foreground">Settings</h2>
                        <button
                            onClick={onClose}
                            className="p-2 hover:bg-surface rounded-lg transition-colors"
                        >
                            <X className="w-5 h-5 text-muted" />
                        </button>
                    </div>

                    {/* Content */}
                    <div className="flex h-[500px]">
                        {/* Sidebar Tabs */}
                        <div className="w-48 border-r border-border p-3 space-y-1">
                            {tabs.map((tab) => (
                                <button
                                    key={tab.id}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-all duration-200
                                        ${activeTab === tab.id
                                            ? 'bg-blue-600/10 text-blue-400 border border-blue-500/20'
                                            : 'text-muted hover:bg-surface hover:text-white border border-transparent'
                                        }`}
                                >
                                    <tab.icon className="w-4 h-4" />
                                    <span className="text-sm font-medium">{tab.label}</span>
                                </button>
                            ))}
                        </div>

                        {/* Tab Content */}
                        <div className="flex-1 p-6 overflow-y-auto custom-scrollbar">
                            {activeTab === 'model' && (
                                <ModelTab
                                    selectedModel={safeSettings.defaultModel}
                                    onSelect={(model) => onUpdateSettings({ defaultModel: model })}
                                />
                            )}

                            {activeTab === 'theme' && (
                                <ThemeTab
                                    selectedTheme={safeSettings.theme}
                                    onSelect={(theme) => onUpdateSettings({ theme })}
                                />
                            )}

                            {activeTab === 'prompt' && (
                                <PromptTab
                                    systemPrompt={safeSettings.systemPrompt}
                                    onUpdate={(prompt) => onUpdateSettings({ systemPrompt: prompt })}
                                />
                            )}

                            {activeTab === 'aiContext' && (
                                <AITaskContextTab
                                    settings={settings}
                                    onUpdate={onUpdateSettings}
                                />
                            )}

                            {activeTab === 'profile' && (
                                <ProfileTab
                                    settings={safeSettings}
                                    onUpdate={onUpdateSettings}
                                />
                            )}
                        </div>
                    </div>
                </div>
            </div>
        </>,
        document.body
    );
}

// Model Tab Component
function ModelTab({ selectedModel, onSelect }: { selectedModel?: string; onSelect: (model: string) => void }) {
    return (
        <div className="space-y-6">
            <div>
                <h3 className="text-sm font-semibold text-foreground mb-1">Default Model</h3>
                <p className="text-xs text-muted mb-4">Choose the AI model for new conversations</p>
            </div>

            {Object.entries(MODEL_CATEGORIES).map(([category, modelIds]) => (
                <div key={category} className="space-y-2">
                    <h4 className="text-[10px] font-bold text-blue-500/80 uppercase tracking-wider">{category}</h4>
                    <div className="space-y-1">
                        {modelIds.map((id) => {
                            const model = MODELS.find((m) => m.id === id);
                            if (!model) return null;
                            const isSelected = model.id === selectedModel;

                            return (
                                <button
                                    key={id}
                                    onClick={() => onSelect(model.id)}
                                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-left transition-all duration-200 border
                                        ${isSelected
                                            ? 'bg-blue-600/10 border-blue-500/20'
                                            : 'border-transparent hover:bg-surface hover:border-border'
                                        }`}
                                >
                                    <div className="flex flex-col gap-0.5">
                                        <span className={`text-sm font-medium ${isSelected ? 'text-blue-400' : 'text-muted'}`}>
                                            {model.displayName}
                                        </span>
                                        <span className="text-[10px] text-muted">
                                            ${model.inputPrice}/M in • ${model.outputPrice}/M out
                                        </span>
                                    </div>
                                    {isSelected && <Check className="w-4 h-4 text-blue-500" />}
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );
}

// Theme Tab Component
function ThemeTab({ selectedTheme, onSelect }: { selectedTheme: Theme; onSelect: (theme: Theme) => void }) {
    const themes: { value: Theme; label: string; description: string }[] = [
        { value: 'light', label: 'Light', description: 'A bright, clean interface' },
        { value: 'dark', label: 'Dark', description: 'Easy on the eyes, great for night use' },
        { value: 'system', label: 'System', description: 'Follows your OS preference' },
    ];

    return (
        <div className="space-y-6">
            <div>
                <h3 className="text-sm font-semibold text-foreground mb-1">Theme</h3>
                <p className="text-xs text-muted mb-4">Choose the appearance of the interface</p>
            </div>

            <div className="space-y-2">
                {themes.map((theme) => (
                    <button
                        key={theme.value}
                        onClick={() => onSelect(theme.value)}
                        className={`w-full flex items-center justify-between px-4 py-4 rounded-xl text-left transition-all duration-200 border
                            ${selectedTheme === theme.value
                                ? 'bg-blue-600/10 border-blue-500/20'
                                : 'border-border hover:bg-surface hover:border-foreground/10'
                            }`}
                    >
                        <div>
                            <span className={`text-sm font-medium ${selectedTheme === theme.value ? 'text-blue-400' : 'text-foreground'}`}>
                                {theme.label}
                            </span>
                            <p className="text-xs text-muted mt-0.5">{theme.description}</p>
                        </div>
                        {selectedTheme === theme.value && <Check className="w-4 h-4 text-blue-500" />}
                    </button>
                ))}
            </div>
        </div>
    );
}

// System Prompt Tab Component
function PromptTab({ systemPrompt, onUpdate }: { systemPrompt: string; onUpdate: (prompt: string) => void }) {
    const [localPrompt, setLocalPrompt] = useState(systemPrompt);

    return (
        <div className="space-y-6">
            <div>
                <h3 className="text-sm font-semibold text-foreground mb-1">System Prompt</h3>
                <p className="text-xs text-muted mb-4">
                    Customize the AI's behavior with a custom instruction. This will be included in every conversation.
                </p>
            </div>

            <textarea
                value={localPrompt}
                onChange={(e) => setLocalPrompt(e.target.value)}
                onBlur={() => onUpdate(localPrompt)}
                placeholder="e.g., You are a helpful coding assistant. Be concise and provide code examples when possible."
                className="w-full h-48 px-4 py-3 bg-surface border border-border rounded-xl text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-blue-500/30 resize-none"
            />

            <div className="flex items-center justify-between text-xs text-muted">
                <span>Changes save automatically</span>
                <span>{localPrompt.length} characters</span>
            </div>
        </div>
    );
}

// Profile Tab Component
function ProfileTab({ settings, onUpdate }: { settings: UserSettings; onUpdate: (updates: Partial<UserSettings>) => void }) {
    const [name, setName] = useState(settings.userName ?? '');
    const [profession, setProfession] = useState(settings.userProfession ?? '');

    return (
        <div className="space-y-6">
            <div>
                <h3 className="text-sm font-semibold text-foreground mb-1">Profile</h3>
                <p className="text-xs text-muted mb-4">
                    Tell the AI about yourself for more personalized responses
                </p>
            </div>

            <div className="space-y-4">
                <div>
                    <label className="block text-xs font-medium text-muted mb-2">Name</label>
                    <input
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onBlur={() => onUpdate({ userName: name })}
                        placeholder="Your name"
                        className="w-full px-4 py-2.5 bg-surface border border-border rounded-xl text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-blue-500/30"
                    />
                </div>

                <div>
                    <label className="block text-xs font-medium text-muted mb-2">Profession / Role</label>
                    <input
                        type="text"
                        value={profession}
                        onChange={(e) => setProfession(e.target.value)}
                        onBlur={() => onUpdate({ userProfession: profession })}
                        placeholder="e.g., Software Engineer, Student, Designer"
                        className="w-full px-4 py-2.5 bg-surface border border-border rounded-xl text-sm text-foreground placeholder:text-muted focus:outline-none focus:border-blue-500/30"
                    />
                </div>

                <div>
                    <label className="block text-xs font-medium text-muted mb-2">Preferred Response Style</label>
                    <div className="grid grid-cols-2 gap-2">
                        {RESPONSE_STYLES.map((style) => (
                            <button
                                key={style.value}
                                onClick={() => onUpdate({ responseStyle: style.value })}
                                className={`flex flex-col items-start px-3 py-2.5 rounded-xl text-left transition-all duration-200 border
                                    ${settings.responseStyle === style.value
                                        ? 'bg-blue-600/10 border-blue-500/20'
                                        : 'border-border hover:bg-surface hover:border-foreground/10'
                                    }`}
                            >
                                <span className={`text-sm font-medium ${settings.responseStyle === style.value ? 'text-blue-400' : 'text-foreground'}`}>
                                    {style.label}
                                </span>
                                <span className="text-[10px] text-muted">{style.description}</span>
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}
