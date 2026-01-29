'use client';

import { UserButton } from "@clerk/nextjs";
import { Authenticated, AuthLoading } from "convex/react";
import Link from 'next/link';
import { Sparkles, MessageSquare, LayoutGrid, ArrowRight, FileText } from 'lucide-react';
import { motion } from 'framer-motion';

const features = [
    {
        id: 'chat',
        title: 'Chat',
        description: 'AI-powered conversations with streaming responses, web search, and tool execution.',
        href: '/chat',
        icon: MessageSquare,
        gradient: 'from-blue-500 to-cyan-400',
        bgGlow: 'bg-blue-500/20',
    },
    {
        id: 'projects',
        title: 'Project Manager',
        description: 'Organize workspaces, track projects with Kanban boards, and manage tasks.',
        href: '/projects',
        icon: LayoutGrid,
        gradient: 'from-violet-500 to-purple-400',
        bgGlow: 'bg-violet-500/20',
    },
    {
        id: 'notes',
        title: 'Notes',
        description: 'Markdown WYSIWYG editor with notebooks, tags, and full-text search.',
        href: '/notes',
        icon: FileText,
        gradient: 'from-emerald-500 to-teal-400',
        bgGlow: 'bg-emerald-500/20',
    },
];

function FeatureCard({ feature, index }: { feature: typeof features[0]; index: number }) {
    const Icon = feature.icon;
    return (
        <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.1 + 0.2, duration: 0.5, ease: 'easeOut' }}
        >
            <Link href={feature.href}>
                <div className="group relative h-full p-6 md:p-8 rounded-2xl md:rounded-3xl bg-surface/40 border border-border/50 hover:border-white/20 backdrop-blur-xl overflow-hidden transition-all duration-500 hover:shadow-2xl hover:-translate-y-1 cursor-pointer">
                    {/* Glow effect */}
                    <div className={`absolute -top-20 -right-20 w-48 md:w-64 h-48 md:h-64 ${feature.bgGlow} blur-3xl rounded-full opacity-0 group-hover:opacity-50 transition-opacity duration-700`} />

                    {/* Icon */}
                    <div className={`relative z-10 w-12 h-12 md:w-16 md:h-16 rounded-xl md:rounded-2xl bg-gradient-to-br ${feature.gradient} flex items-center justify-center mb-4 md:mb-6 shadow-lg group-hover:scale-110 transition-transform duration-300`}>
                        <Icon className="w-6 h-6 md:w-8 md:h-8 text-white" />
                    </div>

                    {/* Content */}
                    <div className="relative z-10">
                        <h3 className="text-2xl font-bold text-foreground mb-3 group-hover:text-white transition-colors">
                            {feature.title}
                        </h3>
                        <p className="text-muted leading-relaxed mb-6 group-hover:text-white/70 transition-colors">
                            {feature.description}
                        </p>

                        {/* Action */}
                        <div className="flex items-center gap-2 text-sm font-medium text-muted group-hover:text-white transition-colors">
                            <span>Get started</span>
                            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                        </div>
                    </div>
                </div>
            </Link>
        </motion.div>
    );
}

export default function DashboardPage() {
    return (
        <div className="min-h-screen bg-background text-foreground font-sans selection:bg-blue-500/30">
            {/* Header */}
            <header className="fixed top-0 w-full border-b border-border bg-background/50 backdrop-blur-xl z-50">
                <div className="max-w-8xl mx-auto px-6 h-16 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center">
                            <Sparkles className="w-5 h-5 text-white" />
                        </div>
                        <span className="font-bold text-lg tracking-tight">Cave Code</span>
                    </div>

                    <div className="flex items-center gap-4">
                        <AuthLoading>
                            <div className="w-8 h-8 rounded-full bg-border animate-pulse" />
                        </AuthLoading>
                        <Authenticated>
                            <UserButton
                                appearance={{
                                    elements: {
                                        avatarBox: "w-8 h-8"
                                    }
                                }}
                            />
                        </Authenticated>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="pt-20 md:pt-32 pb-12 md:pb-16 px-4 md:px-6 max-w-5xl mx-auto">
                <Authenticated>
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.5 }}
                        className="text-center mb-12 md:mb-16"
                    >
                        <h1 className="text-3xl md:text-4xl lg:text-5xl font-bold bg-clip-text text-transparent bg-gradient-to-br from-white via-white to-white/50 mb-3 md:mb-4">
                            Welcome to Cave Code
                        </h1>
                        <p className="text-base md:text-lg text-muted max-w-xl mx-auto">
                            Choose a feature to get started with your AI-powered development workflow.
                        </p>
                    </motion.div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
                        {features.map((feature, index) => (
                            <FeatureCard key={feature.id} feature={feature} index={index} />
                        ))}
                    </div>
                </Authenticated>
            </main>
        </div>
    );
}
