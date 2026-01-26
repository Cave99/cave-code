'use client';

import { SignInButton, UserButton, useUser } from "@clerk/nextjs";
import { Authenticated, Unauthenticated, AuthLoading } from "convex/react";
import Link from 'next/link';
import { Sparkles, Code2, ArrowRight, LayoutGrid } from 'lucide-react';

export default function Home() {
    const { user } = useUser();

    return (
        <div className="min-h-screen bg-background text-foreground font-sans selection:bg-blue-500/30">
            {/* Header */}
            <header className="fixed top-0 w-full border-b border-border bg-background/50 backdrop-blur-xl z-50">
                <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center">
                            <Code2 className="w-5 h-5 text-white" />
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
                        <Unauthenticated>
                            <SignInButton mode="modal">
                                <button className="px-4 py-2 text-sm font-medium bg-white text-black rounded-lg hover:bg-neutral-200 transition-colors">
                                    Sign In
                                </button>
                            </SignInButton>
                        </Unauthenticated>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="pt-32 px-6 max-w-7xl mx-auto">
                <AuthLoading>
                    <div className="flex flex-col items-center justify-center h-[50vh]">
                        <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                    </div>
                </AuthLoading>

                <Unauthenticated>
                    <div className="flex flex-col items-center text-center mt-20">
                        <h1 className="text-5xl md:text-7xl font-bold bg-gradient-to-b from-white to-neutral-500 bg-clip-text text-transparent mb-6 tracking-tight">
                            Build faster with AI.
                        </h1>
                        <p className="text-xl text-muted max-w-2xl mb-10 leading-relaxed">
                            Access a suite of powerful coding tools powered by the latest AI models.
                            Sign in to start building your next big idea.
                        </p>
                        <SignInButton mode="modal">
                            <button className="group relative px-8 py-4 bg-blue-600 text-white font-medium rounded-full overflow-hidden hover:bg-blue-500 transition-all">
                                <span className="relative z-10 flex items-center gap-2">
                                    Get Started <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                                </span>
                            </button>
                        </SignInButton>

                        {/* Visual decor */}
                        <div className="mt-20 relative w-full max-w-4xl aspect-video rounded-xl border border-border bg-surface/50 backdrop-blur overflow-hidden group">
                            <div className="absolute inset-0 bg-gradient-to-tr from-blue-500/10 via-transparent to-purple-500/10 opacity-50 group-hover:opacity-75 transition-opacity" />
                            <div className="absolute inset-0 flex items-center justify-center text-neutral-700 font-mono text-sm">
                                <span className="opacity-50 group-hover:opacity-100 transition-opacity">System.initialize(Auth.current_user)</span>
                            </div>
                        </div>
                    </div>
                </Unauthenticated>

                <Authenticated>
                    <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
                        <div className="mb-12">
                            <h1 className="text-3xl font-bold mb-2">Welcome back{user?.firstName ? `, ${user.firstName}` : ''}.</h1>
                            <p className="text-muted">Select an application to start working.</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                            {/* App Card: Chat */}
                            <Link href="/chat" className="group relative p-6 rounded-2xl bg-surface border border-border hover:border-neutral-700 hover:bg-neutral-800/50 transition-all duration-300">
                                <div className="absolute inset-0 bg-gradient-to-br from-blue-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity rounded-2xl" />

                                <div className="relative z-10">
                                    <div className="w-12 h-12 bg-blue-900/30 rounded-xl flex items-center justify-center mb-4 text-blue-400 group-hover:scale-110 transition-transform duration-300">
                                        <Sparkles className="w-6 h-6" />
                                    </div>
                                    <h3 className="text-xl font-semibold mb-2 group-hover:text-blue-400 transition-colors">Code Assistant</h3>
                                    <p className="text-sm text-muted mb-6">
                                        Chat with advanced AI models to generate code, debug issues, and brainstorm ideas.
                                    </p>
                                    <div className="flex items-center text-sm font-medium text-muted group-hover:text-foreground transition-colors">
                                        Launch App <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />
                                    </div>
                                </div>
                            </Link>

                            {/* App Card: Project Manager */}
                            <Link href="/projects" className="group relative p-6 rounded-2xl bg-surface border border-border hover:border-neutral-700 hover:bg-neutral-800/50 transition-all duration-300">
                                <div className="absolute inset-0 bg-gradient-to-br from-purple-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity rounded-2xl" />

                                <div className="relative z-10">
                                    <div className="w-12 h-12 bg-purple-900/30 rounded-xl flex items-center justify-center mb-4 text-purple-400 group-hover:scale-110 transition-transform duration-300">
                                        <LayoutGrid className="w-6 h-6" />
                                    </div>
                                    <h3 className="text-xl font-semibold mb-2 group-hover:text-purple-400 transition-colors">Project Manager</h3>
                                    <p className="text-sm text-muted mb-6">
                                        Manage your tasks and roadmap with AI assistance.
                                    </p>
                                    <div className="flex items-center text-sm font-medium text-muted group-hover:text-foreground transition-colors">
                                        Launch App <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />
                                    </div>
                                </div>
                            </Link>
                        </div>
                    </div>
                </Authenticated>
            </main>
        </div>
    );
}
