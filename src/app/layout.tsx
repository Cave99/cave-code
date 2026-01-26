import { ClerkProvider } from '@clerk/nextjs';
import ConvexClientProvider from '@/shared/auth/ConvexClientProvider';
import './globals.css';
import React from 'react';

export const metadata = {
    title: 'Cave Code',
    description: 'AI Chat App',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
    return (
        <ClerkProvider>
            <html lang="en" suppressHydrationWarning>
                <head>
                    <link rel="preconnect" href="https://openrouter.ai" />
                </head>
                <body className="bg-background text-foreground bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-900/20 via-background to-background selection:bg-blue-500/30">
                    <ConvexClientProvider>{children}</ConvexClientProvider>
                </body>
            </html>
        </ClerkProvider>
    );
}
