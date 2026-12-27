import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { createSessionStore } from './sessionStore';
import {
	AnalysisIndex,
	AnalysisIndexEntry,
	AnalysisTriageIndexEntry,
	HarvestIndex,
	HarvestIndexEntry,
	SessionMeta,
	isAnalysisIndex,
	isHarvestIndex,
} from './types';

const sessionStore = createSessionStore();

export const ANALYZE_SESSION_FROM_EXPLORER_COMMAND = 'session-control.analyzeSessionFromExplorer';
export const REANALYZE_SESSION_FROM_EXPLORER_COMMAND = 'session-control.reanalyzeSessionFromExplorer';
export const SORT_SESSION_EXPLORER_COMMAND = 'session-control.sortSessionExplorer';
export const SESSION_EXPLORER_SORT_ORDER_STATE_KEY = 'session-control.sessionExplorer.sortOrder';

export type SessionExplorerSortOrder = 'saved-desc' | 'saved-asc' | 'name-asc' | 'name-desc';

export const DEFAULT_SESSION_EXPLORER_SORT_ORDER: SessionExplorerSortOrder = 'saved-desc';

export interface SessionExplorerSortQuickPickItem extends vscode.QuickPickItem {
	sortOrder: SessionExplorerSortOrder;
}

export function isSessionExplorerSortOrder(value: unknown): value is SessionExplorerSortOrder {
	return value === 'saved-desc'
		|| value === 'saved-asc'
		|| value === 'name-asc'
		|| value === 'name-desc';
}

export function createSessionExplorerSortQuickPickItems(
	currentSortOrder: SessionExplorerSortOrder,
): SessionExplorerSortQuickPickItem[] {
	const options: SessionExplorerSortQuickPickItem[] = [
		{ label: 'Date: Newest First', sortOrder: 'saved-desc' },
		{ label: 'Date: Oldest First', sortOrder: 'saved-asc' },
		{ label: 'Session Name: A to Z', sortOrder: 'name-asc' },
		{ label: 'Session Name: Z to A', sortOrder: 'name-desc' },
	];

	return options.map((option) => option.sortOrder === currentSortOrder
		? { ...option, description: 'Current' }
		: option);
}

export function sortSessionExplorerSessions(
	sessions: readonly SessionMeta[],
	sortOrder: SessionExplorerSortOrder,
): SessionMeta[] {
	return [...sessions].sort((left, right) => {
		if (sortOrder === 'saved-desc') {
			return Date.parse(right.savedAt) - Date.parse(left.savedAt);
		}
		if (sortOrder === 'saved-asc') {
			return Date.parse(left.savedAt) - Date.parse(right.savedAt);
		}

		const byName = left.title.localeCompare(right.title, undefined, {
			numeric: true,
			sensitivity: 'base',
		});
		return sortOrder === 'name-asc' ? byName : -byName;
	});
}

interface SessionExplorerSortCommandDeps {
	getSortOrder: () => SessionExplorerSortOrder;
	showQuickPick: (
		items: readonly SessionExplorerSortQuickPickItem[],
		options: vscode.QuickPickOptions,
	) => Promise<SessionExplorerSortQuickPickItem | undefined>;
	setSortOrder: (sortOrder: SessionExplorerSortOrder) => void;
	persistSortOrder: (sortOrder: SessionExplorerSortOrder) => Thenable<void>;
}

export async function runSortSessionExplorerCommand(
	deps: SessionExplorerSortCommandDeps,
): Promise<void> {
	const selected = await deps.showQuickPick(
		createSessionExplorerSortQuickPickItems(deps.getSortOrder()),
		{ placeHolder: 'Sort saved sessions by' },
	);
	if (!selected) {
		return;
	}

	deps.setSortOrder(selected.sortOrder);
	await deps.persistSortOrder(selected.sortOrder);
}

function formatSavedAt(savedAt: string): string {
	const date = new Date(savedAt);
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	const hours = String(date.getHours()).padStart(2, '0');
	const minutes = String(date.getMinutes()).padStart(2, '0');
	return `${date.getFullYear()}-${month}-${day} ${hours}:${minutes}`;
}

export interface SessionExplorerGroup {
	workspaceFolder: vscode.WorkspaceFolder;
	storageDirectory: string;
	sessions: SessionMeta[];
	analyzedSessions: AnalysisIndexEntry[];
	harvestedSessions: HarvestIndexEntry[];
	/** TypeSafe triage signals recorded by /analyze; absent when triage never ran. */
	triagedSessions?: AnalysisTriageIndexEntry[];
}

interface SessionExplorerDeps {
	getWorkspaceFolders: () => readonly vscode.WorkspaceFolder[] | undefined;
	getStoragePath: (workspaceFolder: vscode.WorkspaceFolder) => string;
	listSessions: (storageDirectory: string) => Promise<SessionMeta[]>;
	readAnalysisIndex: (storageDirectory: string) => Promise<AnalysisIndex | null>;
	readHarvestIndex: (storageDirectory: string) => Promise<HarvestIndex | null>;
}

// Read-only index loading for tree rendering. Unlike the analysis store's
// readIndex this never creates directories and never throws: a missing,
// unreadable, or schema-invalid index renders the tree without status badges
// instead of surfacing an error.
async function readExplorerIndexFile<T>(
	indexPath: string,
	isValid: (value: unknown) => value is T,
): Promise<T | null> {
	try {
		const content = await fs.readFile(indexPath, 'utf8');
		const parsed = JSON.parse(content) as unknown;
		return isValid(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

export async function readAnalysisIndexForExplorer(storageDirectory: string): Promise<AnalysisIndex | null> {
	return readExplorerIndexFile(path.join(storageDirectory, 'analysis', 'index.json'), isAnalysisIndex);
}

// Written by Session Control Pro's knowledge harvest; absent unless Pro has
// harvested sessions in this workspace.
export async function readHarvestIndexForExplorer(storageDirectory: string): Promise<HarvestIndex | null> {
	return readExplorerIndexFile(path.join(storageDirectory, 'harvest', 'index.json'), isHarvestIndex);
}

// Part files of a split session share one session id while the index records
// only the root part's file name, so matching by sessionId keeps every part of
// a multi-part save consistent; rootFileName covers index entries written for
// a session id that has since been re-saved.
export function findAnalyzedEntry(
	entries: readonly AnalysisIndexEntry[],
	session: SessionMeta,
): AnalysisIndexEntry | undefined {
	let latest: AnalysisIndexEntry | undefined;
	for (const entry of entries) {
		if (entry.sessionId !== session.id && entry.rootFileName !== session.fileName) {
			continue;
		}

		if (!latest || Date.parse(entry.analyzedAt) > Date.parse(latest.analyzedAt)) {
			latest = entry;
		}
	}

	return latest;
}

// Matches like findAnalyzedEntry so every part of a multi-part save shows the
// same triage signals.
export function findTriagedEntry(
	entries: readonly AnalysisTriageIndexEntry[],
	session: SessionMeta,
): AnalysisTriageIndexEntry | undefined {
	let latest: AnalysisTriageIndexEntry | undefined;
	for (const entry of entries) {
		if (entry.sessionId !== session.id && entry.rootFileName !== session.fileName) {
			continue;
		}

		if (!latest || Date.parse(entry.triagedAt) > Date.parse(latest.triagedAt)) {
			latest = entry;
		}
	}

	return latest;
}

function formatProbability(value: number): string {
	return `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
}

export function formatTriageTooltipLines(entry: AnalysisTriageIndexEntry): string[] {
	const headline = entry.skipped
		? 'Triage: skipped as low-signal'
		: `Triage: priority ${formatProbability(entry.priority ?? 0)}`;
	const { signals } = entry;
	const details = [
		...(signals.friction === undefined ? [] : [`Friction ${signals.friction}/3`]),
		...(signals.toolFailureLoops === undefined ? [] : [`Tool failure loops ${signals.toolFailureLoops}/3`]),
		...(signals.instructionViolation === undefined ? [] : [`Instruction violation ${formatProbability(signals.instructionViolation)}`]),
		...(signals.controlFileLesson === undefined ? [] : [`Control-file lesson ${formatProbability(signals.controlFileLesson)}`]),
		...(signals.trivial === undefined ? [] : [`Trivial ${formatProbability(signals.trivial)}`]),
	];
	return details.length > 0 ? [headline, `  ${details.join(' · ')}`] : [headline];
}

// Harvest entries carry no rootFileName, but part files of a split session
// share one session id, so id matching keeps multi-part saves consistent.
export function findHarvestedEntry(
	entries: readonly HarvestIndexEntry[],
	session: SessionMeta,
): HarvestIndexEntry | undefined {
	let latest: HarvestIndexEntry | undefined;
	for (const entry of entries) {
		if (entry.sessionId !== session.id) {
			continue;
		}

		if (!latest || Date.parse(entry.harvestedAt) > Date.parse(latest.harvestedAt)) {
			latest = entry;
		}
	}

	return latest;
}

export class SessionExplorerWorkspaceItem extends vscode.TreeItem {
	constructor(public readonly group: SessionExplorerGroup) {
		super(group.workspaceFolder.name, vscode.TreeItemCollapsibleState.Expanded);
		// Explicit, stable id keyed by storage directory. Without an id VS Code
		// derives one from the label, which collides when folder names repeat.
		this.id = `workspace:${group.storageDirectory}`;
		this.description = `${group.sessions.length} session${group.sessions.length === 1 ? '' : 's'}`;
		this.tooltip = group.workspaceFolder.uri.fsPath;
		this.contextValue = 'session-control.workspace';
		this.iconPath = vscode.ThemeIcon.Folder;
	}
}

export class SessionExplorerSessionItem extends vscode.TreeItem {
	readonly fileName: string;
	readonly storageDirectory: string;
	readonly workspaceFolder: vscode.WorkspaceFolder;

	constructor(group: SessionExplorerGroup, public readonly session: SessionMeta) {
		super(session.title, vscode.TreeItemCollapsibleState.None);
		this.fileName = session.fileName;
		this.storageDirectory = group.storageDirectory;
		this.workspaceFolder = group.workspaceFolder;
		// Explicit, stable id keyed by the file path so VS Code can track each
		// node individually. Without an id VS Code derives one from the title,
		// so sessions sharing a title (e.g. multi-part saves) collide and a
		// deleted session keeps showing because a sibling node reuses its id.
		this.id = `session:${path.join(group.storageDirectory, session.fileName)}`;
		this.resourceUri = vscode.Uri.file(path.join(group.storageDirectory, session.fileName));
		// Analyzed and harvested are independent statuses, so both are shown as
		// text badges that compose (`analyzed`, `harvested`, or both) — an icon
		// color alone cannot distinguish the combinations.
		const analyzed = findAnalyzedEntry(group.analyzedSessions, session);
		const harvested = findHarvestedEntry(group.harvestedSessions, session);
		const badges = [
			...(analyzed ? ['analyzed'] : []),
			...(harvested ? ['harvested'] : []),
		];
		this.description = [formatSavedAt(session.savedAt), `${session.turnCount} turns`, ...badges].join(' · ');
		const tooltipLines = [session.savedAt, session.fileName];
		if (analyzed) {
			tooltipLines.push(`Analyzed: ${analyzed.analyzedAt}`);
		}
		if (harvested) {
			tooltipLines.push(`Harvested: ${harvested.harvestedAt}`);
		}
		const triaged = findTriagedEntry(group.triagedSessions ?? [], session);
		if (triaged) {
			tooltipLines.push(...formatTriageTooltipLines(triaged));
		}
		this.tooltip = tooltipLines.join('\n');
		// Each state combination gets its own icon shape so it stays glanceable
		// without relying on color alone; the tint is secondary reinforcement.
		if (analyzed && harvested) {
			this.iconPath = new vscode.ThemeIcon('library', new vscode.ThemeColor('charts.purple'));
		} else if (analyzed) {
			this.iconPath = new vscode.ThemeIcon('graph', new vscode.ThemeColor('charts.green'));
		} else if (harvested) {
			this.iconPath = new vscode.ThemeIcon('book', new vscode.ThemeColor('charts.orange'));
		} else {
			this.iconPath = new vscode.ThemeIcon('comment-discussion');
		}
		this.contextValue = analyzed
			? 'session-control.session.analyzed'
			: 'session-control.session';
		this.command = {
			command: 'session-control.openSessionFromExplorer',
			title: 'Open Saved Session',
			arguments: [this],
		};
	}
}

export type SessionExplorerAnalysisCommandHandler = (
	item: SessionExplorerSessionItem | undefined,
) => Promise<void>;

export function registerSessionExplorerAnalysisCommands(
	registerCommand: (
		command: string,
		handler: SessionExplorerAnalysisCommandHandler,
	) => vscode.Disposable,
	handler: SessionExplorerAnalysisCommandHandler,
): vscode.Disposable[] {
	return [
		registerCommand(ANALYZE_SESSION_FROM_EXPLORER_COMMAND, handler),
		registerCommand(REANALYZE_SESSION_FROM_EXPLORER_COMMAND, handler),
	];
}

export type SessionExplorerNode = SessionExplorerWorkspaceItem | SessionExplorerSessionItem;

function getStoragePath(workspaceFolder: vscode.WorkspaceFolder): string {
	const configured = vscode.workspace
		.getConfiguration('session-control', workspaceFolder.uri)
		.get<string>('storagePath', '.chat');

	if (!configured.trim()) {
		throw new Error('session-control.storagePath must not be empty.');
	}

	if (path.isAbsolute(configured)) {
		throw new Error('session-control.storagePath must be relative to the workspace folder.');
	}

	const resolved = path.resolve(workspaceFolder.uri.fsPath, configured);
	const relative = path.relative(workspaceFolder.uri.fsPath, resolved);
	if (relative.startsWith('..') || path.isAbsolute(relative)) {
		throw new Error('session-control.storagePath must stay within the workspace folder.');
	}

	return resolved;
}

function createDefaultDeps(): SessionExplorerDeps {
	return {
		getWorkspaceFolders: () => vscode.workspace.workspaceFolders,
		getStoragePath,
		listSessions: (storageDirectory: string) => sessionStore.listSessions(storageDirectory),
		readAnalysisIndex: (storageDirectory: string) => readAnalysisIndexForExplorer(storageDirectory),
		readHarvestIndex: (storageDirectory: string) => readHarvestIndexForExplorer(storageDirectory),
	};
}

export async function listSessionExplorerGroups(
	depsOverrides: Partial<SessionExplorerDeps> = {},
): Promise<SessionExplorerGroup[]> {
	const deps = {
		...createDefaultDeps(),
		...depsOverrides,
	};

	const workspaceFolders = deps.getWorkspaceFolders();
	if (!workspaceFolders?.length) {
		return [];
	}

	const groups = await Promise.all(
		workspaceFolders.map(async (workspaceFolder) => {
			const storageDirectory = deps.getStoragePath(workspaceFolder);
			const [sessions, analysisIndex, harvestIndex] = await Promise.all([
				deps.listSessions(storageDirectory),
				deps.readAnalysisIndex(storageDirectory),
				deps.readHarvestIndex(storageDirectory),
			]);
			return {
				workspaceFolder,
				storageDirectory,
				sessions,
				analyzedSessions: analysisIndex?.analyzedSessions ?? [],
				harvestedSessions: harvestIndex?.sessions ?? [],
				...(analysisIndex?.triagedSessions ? { triagedSessions: analysisIndex.triagedSessions } : {}),
			};
		}),
	);

	return groups.filter((group) => group.sessions.length > 0);
}

export interface SessionExplorerViewLike {
	onDidChangeVisibility(listener: (event: { visible: boolean }) => void): vscode.Disposable;
}

// VS Code keeps a hidden tree view's nodes cached and does not re-query them
// when the view is shown again, so sessions saved while the sidebar was closed
// (e.g. by auto-save) would not appear until some other trigger refreshed the
// tree. Refresh whenever the view becomes visible.
export function registerSessionExplorerVisibilityRefresh(
	view: SessionExplorerViewLike,
	refresh: () => void,
): vscode.Disposable {
	return view.onDidChangeVisibility((event) => {
		if (event.visible) {
			refresh();
		}
	});
}

const STATUS_INDEX_GLOBS = ['analysis/index.json', 'harvest/index.json'] as const;
const STATUS_INDEX_REFRESH_DELAY_MS = 300;

export interface SessionExplorerStatusIndexWatchDeps {
	getWorkspaceFolders: () => readonly vscode.WorkspaceFolder[] | undefined;
	getStoragePath: (workspaceFolder: vscode.WorkspaceFolder) => string;
	watchFile: (storageDirectory: string, glob: string, onChange: () => void) => vscode.Disposable;
	onDidChangeWorkspaceFolders: (listener: () => void) => vscode.Disposable;
	onDidChangeStoragePath: (listener: () => void) => vscode.Disposable;
	refreshDelayMs: number;
}

function createDefaultStatusIndexWatchDeps(): SessionExplorerStatusIndexWatchDeps {
	return {
		getWorkspaceFolders: () => vscode.workspace.workspaceFolders,
		getStoragePath,
		watchFile: (storageDirectory, glob, onChange) => {
			const watcher = vscode.workspace.createFileSystemWatcher(
				new vscode.RelativePattern(vscode.Uri.file(storageDirectory), glob),
			);
			return vscode.Disposable.from(
				watcher,
				watcher.onDidCreate(onChange),
				watcher.onDidChange(onChange),
				watcher.onDidDelete(onChange),
			);
		},
		onDidChangeWorkspaceFolders: (listener) => vscode.workspace.onDidChangeWorkspaceFolders(() => listener()),
		onDidChangeStoragePath: (listener) =>
			vscode.workspace.onDidChangeConfiguration((event) => {
				if (event.affectsConfiguration('session-control.storagePath')) {
					listener();
				}
			}),
		refreshDelayMs: STATUS_INDEX_REFRESH_DELAY_MS,
	};
}

// Analysis and harvest handed off to an external agent finish outside this
// extension: the agent writes the index file itself, so no command callback
// refreshes the tree. Watch the index files so status badges and inline
// actions update as soon as the agent records its result.
export function registerSessionExplorerStatusIndexRefresh(
	refresh: () => void,
	depsOverrides: Partial<SessionExplorerStatusIndexWatchDeps> = {},
): vscode.Disposable {
	const deps = { ...createDefaultStatusIndexWatchDeps(), ...depsOverrides };
	let watchers: vscode.Disposable[] = [];
	let pendingRefresh: ReturnType<typeof setTimeout> | undefined;

	const scheduleRefresh = (): void => {
		clearTimeout(pendingRefresh);
		pendingRefresh = setTimeout(refresh, deps.refreshDelayMs);
	};
	const disposeWatchers = (): void => {
		for (const watcher of watchers) {
			watcher.dispose();
		}
		watchers = [];
	};
	const watchStorageDirectories = (): void => {
		disposeWatchers();
		for (const workspaceFolder of deps.getWorkspaceFolders() ?? []) {
			let storageDirectory: string;
			try {
				storageDirectory = deps.getStoragePath(workspaceFolder);
			} catch {
				// An invalid storagePath is reported by the tree itself.
				continue;
			}
			for (const glob of STATUS_INDEX_GLOBS) {
				watchers.push(deps.watchFile(storageDirectory, glob, scheduleRefresh));
			}
		}
	};

	watchStorageDirectories();
	const subscriptions = [
		deps.onDidChangeWorkspaceFolders(watchStorageDirectories),
		deps.onDidChangeStoragePath(watchStorageDirectories),
	];

	return {
		dispose: () => {
			clearTimeout(pendingRefresh);
			disposeWatchers();
			for (const subscription of subscriptions) {
				subscription.dispose();
			}
		},
	};
}

export class SessionExplorerProvider implements vscode.TreeDataProvider<SessionExplorerNode> {
	private readonly onDidChangeTreeDataEmitter = new vscode.EventEmitter<SessionExplorerNode | undefined>();
	readonly onDidChangeTreeData = this.onDidChangeTreeDataEmitter.event;

	constructor(
		private readonly depsOverrides: Partial<SessionExplorerDeps> = {},
		private sortOrder: SessionExplorerSortOrder = DEFAULT_SESSION_EXPLORER_SORT_ORDER,
		// Receives the resource URIs of listed session items so a decoration
		// provider (e.g. Jev session indicators) can badge them.
		private readonly onSessionItemsListed?: (uris: vscode.Uri[]) => void,
	) {}

	get currentSortOrder(): SessionExplorerSortOrder {
		return this.sortOrder;
	}

	refresh(): void {
		this.onDidChangeTreeDataEmitter.fire(undefined);
	}

	setSortOrder(sortOrder: SessionExplorerSortOrder): void {
		if (sortOrder === this.sortOrder) {
			return;
		}

		this.sortOrder = sortOrder;
		this.refresh();
	}

	getTreeItem(element: SessionExplorerNode): vscode.TreeItem {
		return element;
	}

	async getChildren(element?: SessionExplorerNode): Promise<SessionExplorerNode[]> {
		if (!element) {
			const groups = await listSessionExplorerGroups(this.depsOverrides);
			return groups.map((group) => new SessionExplorerWorkspaceItem(group));
		}

		if (element instanceof SessionExplorerWorkspaceItem) {
			const items = sortSessionExplorerSessions(element.group.sessions, this.sortOrder)
				.map((session) => new SessionExplorerSessionItem(element.group, session));
			this.onSessionItemsListed?.(items.flatMap((item) => (item.resourceUri ? [item.resourceUri] : [])));
			return items;
		}

		return [];
	}
}
