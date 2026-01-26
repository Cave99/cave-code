# Cave Code - Project Structure

A modular Next.js webapp with AI-powered chat and project management features.

## Tech Stack

- **Framework**: Next.js 16.1.4 (App Router)
- **Database**: Convex (serverless real-time database)
- **Authentication**: Clerk
- **AI**: OpenRouter + MCP (Model Context Protocol)
- **Styling**: Tailwind CSS 4
- **UI**: Framer Motion, @dnd-kit, Lucide React

## Directory Structure

```
cave-code/
├── src/
│   ├── app/                          # Next.js App Router pages
│   │   ├── (unauthenticated)/        # Route group: Public pages
│   │   │   ├── page.tsx              # Hero landing page
│   │   │   └── sign-in/              # Clerk sign-in
│   │   ├── (authenticated)/          # Route group: Protected pages
│   │   │   ├── layout.tsx            # Main app layout
│   │   │   ├── home/page.tsx         # Dashboard with app cards
│   │   │   ├── chat/
│   │   │   │   └── page.tsx          # AI chat interface
│   │   │   └── projects/
│   │   │       ├── page.tsx          # Projects list
│   │   │       └── [projectId]/
│   │   │           └── page.tsx      # Project board (kanban/list)
│   │   ├── api/                      # API routes
│   │   │   ├── chat/route.ts         # Streaming AI chat
│   │   │   ├── generate-title/route.ts
│   │   │   └── projects/ai-generate/route.ts
│   │   ├── layout.tsx                # Root layout (Clerk + Convex)
│   │   └── sign-up/                  # Clerk sign-up
│   │
│   ├── features/                     # Feature-scoped modules
│   │   ├── chat/
│   │   │   ├── components/
│   │   │   │   ├── ChatInput.tsx     # Message input with model selection
│   │   │   │   ├── ChatMessage.tsx   # Message bubble display
│   │   │   │   ├── ChatSidebar.tsx   # Conversation list
│   │   │   │   ├── ModelSelector.tsx # AI model dropdown
│   │   │   │   └── MarkdownRenderer.tsx
│   │   │   └── hooks/
│   │   │       └── useChat.ts        # Chat logic + streaming
│   │   │
│   │   ├── projects/
│   │   │   ├── components/
│   │   │   │   ├── ProjectCard.tsx
│   │   │   │   ├── ProjectListView.tsx
│   │   │   │   ├── KanbanColumn.tsx
│   │   │   │   ├── ListColumn.tsx
│   │   │   │   ├── TaskCard.tsx
│   │   │   │   ├── SortableTaskCard.tsx
│   │   │   │   ├── CreateProjectModal.tsx
│   │   │   │   ├── CreateTaskModal.tsx
│   │   │   │   ├── TaskModal.tsx
│   │   │   │   ├── AICommandInput.tsx  # AI task generation
│   │   │   │   ├── QuickAddTask.tsx
│   │   │   │   ├── WorkspaceSwitcher.tsx
│   │   │   │   └── index.ts           # Barrel export
│   │   │   └── hooks/
│   │   │       ├── useProjects.ts     # CRUD for projects/workspaces
│   │   │       ├── useTasks.ts        # CRUD for tasks
│   │   │       ├── useKanban.ts       # Kanban board + drag-drop
│   │   │       ├── useAIAssistant.ts  # AI task generation
│   │   │       └── index.ts           # Barrel export
│   │   │
│   │   └── settings/
│   │       ├── components/
│   │       │   ├── SettingsModal.tsx
│   │       │   └── AITaskContextTab.tsx
│   │       └── hooks/
│   │           └── useSettings.ts
│   │
│   ├── shared/                       # Cross-cutting concerns
│   │   ├── auth/
│   │   │   └── ConvexClientProvider.tsx
│   │   ├── api/
│   │   │   └── index.ts              # chatApi wrapper
│   │   └── lib/
│   │       └── ai/
│   │           ├── client.ts         # OpenRouter streaming
│   │           ├── config.ts         # API keys config
│   │           ├── types.ts          # TypeScript types
│   │           ├── utils.ts          # Streaming utilities
│   │           ├── mcp-client.ts     # MCP tool integration
│   │           └── index.ts          # Barrel export
│   │
│   ├── ui/                           # Atomic UI components (future)
│   ├── context/
│   │   └── ProjectContext.tsx        # Active workspace state
│   └── middleware.ts                 # Clerk auth protection
│
├── convex/                           # Convex database functions
│   ├── schema.ts                     # Database schema
│   ├── auth.config.ts                # Clerk auth integration
│   ├── conversations.ts              # Chat conversations
│   ├── messages.ts                   # Chat messages
│   ├── workspaces.ts                 # User workspaces
│   ├── projects.ts                   # Projects
│   ├── milestones.ts                 # Project milestones
│   ├── tasks.ts                      # Tasks + subtasks
│   ├── kanban.ts                     # Kanban board data
│   ├── tags.ts                       # Task tags
│   ├── dependencies.ts               # Task dependencies
│   ├── settings.ts                   # User settings
│   ├── aiSettings.ts                 # AI context settings
│   └── aiTasks.ts                    # AI task generation
│
└── public/                           # Static assets
```

## Key Modules

### Chat Module (`features/chat/`)

- AI-powered conversations with streaming responses
- Model selection (OpenRouter supports multiple providers)
- Tool execution via MCP (Model Context Protocol)
- Web search via Tavily

### Projects Module (`features/projects/`)

- Workspaces (containers for projects)
- Projects with status tracking
- Milestones and tasks with subtasks
- Kanban board and list views
- Drag-and-drop with @dnd-kit
- AI task generation from natural language

### Shared Layer (`shared/`)

- `lib/ai/`: All AI-related code (client, types, MCP)
- `api/`: Client-side API wrappers
- `auth/`: Convex provider with Clerk integration

## Import Conventions

```typescript
// Feature imports
import { ChatInput } from '@/features/chat/components/ChatInput';
import { useChat } from '@/features/chat/hooks/useChat';
import { useProjects } from '@/features/projects/hooks/useProjects';

// Shared imports
import { chatApi } from '@/shared/api';
import { ReasoningEffort } from '@/shared/lib/ai/types';
import ConvexClientProvider from '@/shared/auth/ConvexClientProvider';

// Convex imports (generated types)
import { api } from '@/convex/_generated/api';
import { Id } from '@/convex/_generated/dataModel';
```

## Routing

| Path | File | Description |
|------|------|-------------|
| `/` | `(unauthenticated)/page.tsx` | Hero landing (public) |
| `/home` | `(authenticated)/home/page.tsx` | Dashboard (auth required) |
| `/chat` | `(authenticated)/chat/page.tsx` | AI chat interface |
| `/projects` | `(authenticated)/projects/page.tsx` | Projects list |
| `/projects/[id]` | `(authenticated)/projects/[id]/page.tsx` | Project board |

## Database Schema (Convex)

Tables: `conversations`, `messages`, `userSettings`, `workspaces`, `projects`, `milestones`, `tasks`, `tags`, `task_tags`, `task_dependencies`

All mutations/queries enforce Clerk authentication via `ctx.auth.getUserIdentity()`.
