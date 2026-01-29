/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as aiSettings from "../aiSettings.js";
import type * as aiTasks from "../aiTasks.js";
import type * as conversations from "../conversations.js";
import type * as dependencies from "../dependencies.js";
import type * as kanban from "../kanban.js";
import type * as messages from "../messages.js";
import type * as milestones from "../milestones.js";
import type * as notes from "../notes.js";
import type * as projects from "../projects.js";
import type * as settings from "../settings.js";
import type * as tags from "../tags.js";
import type * as tasks from "../tasks.js";
import type * as workspaces from "../workspaces.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  aiSettings: typeof aiSettings;
  aiTasks: typeof aiTasks;
  conversations: typeof conversations;
  dependencies: typeof dependencies;
  kanban: typeof kanban;
  messages: typeof messages;
  milestones: typeof milestones;
  notes: typeof notes;
  projects: typeof projects;
  settings: typeof settings;
  tags: typeof tags;
  tasks: typeof tasks;
  workspaces: typeof workspaces;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
