'use client';

import { SignInButton, UserButton, useUser } from "@clerk/nextjs";
import { AuthLoading, Unauthenticated } from "convex/react";
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Code2, ArrowRight } from 'lucide-react';

export default function HeroPage() {
    const { user, isLoaded } = useUser();
    const router = useRouter();

    // Redirect authenticated users to the home page
    useEffect(() => {
        if (isLoaded && user) {
            router.replace('/home');
        }
    }, [isLoaded, user, router]);

    return (
        <div className="min-h-screen bg-background text-foreground font-sans selection:bg-blue-500/30">
            {/* Header */}
            <header className="fixed top-0 w-full border-b border-border bg-background/50 backdrop-blur-xl z-50">
                <div className="max-w-8xl mx-auto px-6 h-16 flex items-center justify-between">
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

            {/* Hero Content */}
            <main className="pt-32 px-6 max-w-7xl mx-auto">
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
            </main>
        </div>
    );
}

import { Authenticated } from "convex/react";
