import * as assert from 'node:assert';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
	ANALYZE_SESSION_FROM_EXPLORER_COMMAND,
	DEFAULT_SESSION_EXPLORER_SORT_ORDER,
	REANALYZE_SESSION_FROM_EXPLORER_COMMAND,
	SORT_SESSION_EXPLORER_COMMAND,
	createSessionExplorerSortQuickPickItems,
	findAnalyzedEntry,
	findHarvestedEntry,
	isSessionExplorerSortOrder,
	listSessionExplorerGroups,
	readAnalysisIndexForExplorer,
	readHarvestIndexForExplorer,
	registerSessionExplorerAnalysisCommands,
	registerSessionExplorerStatusIndexRefresh,
	registerSessionExplorerVisibilityRefresh,
	runSortSessionExplorerCommand,
	sortSessionExplorerSessions,
	SessionExplorerGroup,
	SessionExplorerProvider,
	SessionExplorerSessionItem,
	SessionExplorerWorkspaceItem,
} from '../../src/sessionExplorer';
import { createSessionStore } from '../../src/sessionStore';
import { AnalysisIndex, AnalysisIndexEntry, ChatSession, HarvestIndex, HarvestIndexEntry, SessionMeta } from '../../src/types';

interface CommandContribution {
	command: string;
	title: string;
	icon?: string;
}

interface MenuContribution {
	command: string;
	when?: string;
	group?: string;
}

interface SettingContribution {
	type?: string;
	default?: unknown;
	scope?: string;
	description?: string;
}

interface PackageManifest {
	contributes: {
		commands: CommandContribution[];
		configuration: {
			properties: Record<string, SettingContribution>;
		};
		menus: {
			commandPalette?: MenuContribution[];
			'view/title'?: MenuContribution[];
			'view/item/context'?: MenuContribution[];
			'explorer/context'?: MenuContribution[];
			'editor/title'?: MenuContribution[];
		};
		viewsWelcome?: { view: string; contents: string; when?: string }[];
	};
}

// Start with a fixed local wall-clock time, then store it as ISO just like a
// real savedAt value. This keeps the assertion portable across runner zones.
const PRO_SEARCH_SESSIONS_COMMAND = 'session-control-pro.searchSessions';
const PRO_EXPORT_SESSION_TO_CONTROL_FILE_COMMAND = 'session-control-pro.exportSessionToControlFile';
const PRO_SYNC_AI_SKILLS_COMMAND = 'session-control-pro.syncAiSkills';
const PRO_GIT_SYNC_PUSH_COMMAND = 'session-control-pro.gitSyncPush';
const PRO_GIT_SYNC_PULL_COMMAND = 'session-control-pro.gitSyncPull';
const IMPLEMENT_ANALYSIS_FROM_EXPLORER_COMMAND = 'session-control.implementAnalysisFromExplorer';

const KNOWN_LOCAL_SAVED_AT = new Date(2026, 3, 12, 4, 0, 0, 0).toISOString();
const KNOWN_LOCAL_SAVED_AT_TEXT = '2026-04-12 04:00';

function createWorkspaceFolder(rootPath: string, name: string, index: number): vscode.WorkspaceFolder {
	return {
		uri: vscode.Uri.file(rootPath),
		name,
		index,
	} as vscode.WorkspaceFolder;
}

function createSession(title: string, fileName: string, savedAt: string, id?: string): SessionMeta {
	return {
		id: id ?? `${title}-${savedAt}`,
		title,
		savedAt,
		fileName,
		turnCount: 4,
		git: null,
	};
}

function createAnalyzedEntry(overrides: Partial<AnalysisIndexEntry> = {}): AnalysisIndexEntry {
	return {
		fingerprint: 'fingerprint-1',
		sessionId: 'session-1',
		title: 'Analyzed Session',
		savedAt: '2026-04-12T10:00:00.000Z',
		analyzedAt: '2026-04-13T09:00:00.000Z',
		reportPath: 'analysis/reports/report.md',
		...overrides,
	};
}

function createAnalysisIndex(analyzedSessions: AnalysisIndexEntry[]): AnalysisIndex {
	return {
		version: 1,
		updatedAt: '2026-04-13T09:00:00.000Z',
		reports: [],
		analyzedSessions,
	};
}

function createHarvestedEntry(overrides: Partial<HarvestIndexEntry> = {}): HarvestIndexEntry {
	return {
		sessionId: 'session-1',
		harvestedAt: '2026-04-14T09:00:00.000Z',
		...overrides,
	};
}

function createHarvestIndex(sessions: HarvestIndexEntry[]): HarvestIndex {
	return {
		version: 1,
		sessions,
	};
}

function createStoredSession(title: string, savedAt: string): ChatSession {
	return {
		version: 1,
		id: 'auto-save-session',
		title,
		savedAt,
		git: null,
		vscodeVersion: '1.115.0',
		totalTurns: 1,
		part: null,
		totalParts: null,
		previousPartFile: null,
		nextPartFile: null,
		turns: [
			{
				type: 'response',
				participant: 'copilot',
				content: 'Saved response',
				toolCalls: [],
				timestamp: savedAt,
			},
		],
		markdownSummary: '# Chat: Auto-Saved Session',
		origin: {
			saveKind: 'auto',
			sourceId: 'copilot-vscode',
			sourceSessionId: 'source-session',
			sourceRevision: 'revision-1',
		},
	};
}

function createGroup(
	workspaceFolder: vscode.WorkspaceFolder,
	sessions: SessionMeta[],
	analyzedSessions: AnalysisIndexEntry[] = [],
): SessionExplorerGroup {
	return {
		workspaceFolder,
		storageDirectory: path.join(workspaceFolder.uri.fsPath, '.chat'),
		sessions,
		analyzedSessions,
		harvestedSessions: [],
	};
}

async function readPackageManifest(): Promise<PackageManifest> {
	const manifestPath = path.resolve(__dirname, '..', '..', '..', 'package.json');
	return JSON.parse(await fs.readFile(manifestPath, 'utf8')) as PackageManifest;
}

async function getSessionItems(provider: SessionExplorerProvider): Promise<SessionExplorerSessionItem[]> {
	const rootNodes = await provider.getChildren();
	const items: SessionExplorerSessionItem[] = [];
	for (const rootNode of rootNodes) {
		const children = await provider.getChildren(rootNode);
		items.push(...(children as SessionExplorerSessionItem[]));
	}
	return items;
}

suite('session explorer', () => {
	test('listSessionExplorerGroups returns only workspaces with sessions', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const beta = createWorkspaceFolder('C:/beta', 'beta', 1);

		const groups = await listSessionExplorerGroups({
			getWorkspaceFolders: () => [alpha, beta],
			getStoragePath: (workspaceFolder) => `${workspaceFolder.uri.fsPath}/.chat`,
			listSessions: async (storageDirectory) => storageDirectory.includes('alpha')
				? [createSession('Alpha Session', 'alpha.json', '2026-04-12T10:00:00.000Z')]
				: [],
		});

		assert.equal(groups.length, 1);
		assert.equal(groups[0]?.workspaceFolder.name, 'alpha');
		assert.equal(groups[0]?.sessions[0]?.title, 'Alpha Session');
	});

	test('SessionExplorerProvider returns workspace nodes and session leaf nodes', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Alpha Session', 'alpha.json', '2026-04-12T10:00:00.000Z'),
			],
		});

		const rootNodes = await provider.getChildren();
		assert.equal(rootNodes.length, 1);
		assert.equal(rootNodes[0] instanceof SessionExplorerWorkspaceItem, true);

		const workspaceNode = rootNodes[0] as SessionExplorerWorkspaceItem;
		assert.equal(workspaceNode.description, '1 session');
		assert.equal(workspaceNode.tooltip, alpha.uri.fsPath);
		assert.equal(workspaceNode.contextValue, 'session-control.workspace');
		assert.equal(workspaceNode.iconPath, vscode.ThemeIcon.Folder);
		const childNodes = await provider.getChildren(workspaceNode);
		assert.equal(childNodes.length, 1);
		assert.equal(childNodes[0] instanceof SessionExplorerSessionItem, true);
		assert.equal(childNodes[0]?.label, 'Alpha Session');
	});

	test('refresh makes a newly auto-saved filesystem session visible', async () => {
		const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'session-explorer-auto-save-'));
		const storageDirectory = path.join(tempRoot, '.chat');
		const workspaceFolder = createWorkspaceFolder(tempRoot, 'auto-save-workspace', 0);
		const store = createSessionStore();
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [workspaceFolder],
			getStoragePath: () => storageDirectory,
			listSessions: (directory) => store.listSessions(directory),
		});
		let refreshCount = 0;
		const subscription = provider.onDidChangeTreeData(() => {
			refreshCount += 1;
		});

		try {
			assert.deepEqual(await provider.getChildren(), []);

			await store.writeSession(
				storageDirectory,
				createStoredSession('Visible Auto-Save', '2026-07-30T12:00:00.000Z'),
				{ includeTimestampInFileName: false },
			);
			provider.refresh();

			const rootNodes = await provider.getChildren();
			assert.equal(refreshCount, 1);
			assert.equal(rootNodes.length, 1);
			const sessionNodes = await provider.getChildren(rootNodes[0] as SessionExplorerWorkspaceItem);
			assert.equal(sessionNodes.length, 1);
			assert.equal(sessionNodes[0]?.label, 'Visible Auto-Save');
		} finally {
			subscription.dispose();
			await fs.rm(tempRoot, { recursive: true, force: true });
		}
	});

	test('sortSessionExplorerSessions supports date and name directions without mutating sessions', () => {
		const sessions = [
			createSession('Zulu', 'zulu.json', '2026-04-12T10:00:00.000Z'),
			createSession('Alpha 10', 'alpha-10.json', '2026-04-12T12:00:00.000Z'),
			createSession('Alpha 2', 'alpha-2.json', '2026-04-12T11:00:00.000Z'),
		];
		const originalFileNames = sessions.map((session) => session.fileName);

		assert.deepEqual(
			sortSessionExplorerSessions(sessions, 'saved-desc').map((session) => session.fileName),
			['alpha-10.json', 'alpha-2.json', 'zulu.json'],
		);
		assert.deepEqual(
			sortSessionExplorerSessions(sessions, 'saved-asc').map((session) => session.fileName),
			['zulu.json', 'alpha-2.json', 'alpha-10.json'],
		);
		assert.deepEqual(
			sortSessionExplorerSessions(sessions, 'name-asc').map((session) => session.fileName),
			['alpha-2.json', 'alpha-10.json', 'zulu.json'],
		);
		assert.deepEqual(
			sortSessionExplorerSessions(sessions, 'name-desc').map((session) => session.fileName),
			['zulu.json', 'alpha-10.json', 'alpha-2.json'],
		);
		assert.deepEqual(sessions.map((session) => session.fileName), originalFileNames);
	});

	test('SessionExplorerProvider sorts within each workspace and refreshes only when the order changes', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const beta = createWorkspaceFolder('C:/beta', 'beta', 1);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha, beta],
			getStoragePath: (workspaceFolder) => `${workspaceFolder.uri.fsPath}/.chat`,
			listSessions: async (storageDirectory) => storageDirectory.includes('alpha')
				? [
					createSession('Zulu', 'alpha-zulu.json', '2026-04-12T10:00:00.000Z'),
					createSession('Alpha', 'alpha-alpha.json', '2026-04-12T11:00:00.000Z'),
				]
				: [
					createSession('Delta', 'beta-delta.json', '2026-04-12T12:00:00.000Z'),
					createSession('Bravo', 'beta-bravo.json', '2026-04-12T09:00:00.000Z'),
				],
		});
		let refreshCount = 0;
		const subscription = provider.onDidChangeTreeData(() => {
			refreshCount += 1;
		});

		const roots = await provider.getChildren();
		assert.deepEqual(roots.map((root) => root.label), ['alpha', 'beta']);
		assert.equal(provider.currentSortOrder, DEFAULT_SESSION_EXPLORER_SORT_ORDER);
		assert.deepEqual(
			(await provider.getChildren(roots[0])).map((item) => item.label),
			['Alpha', 'Zulu'],
		);
		assert.deepEqual(
			(await provider.getChildren(roots[1])).map((item) => item.label),
			['Delta', 'Bravo'],
		);

		provider.setSortOrder('name-asc');
		provider.setSortOrder('name-asc');
		assert.equal(refreshCount, 1);
		assert.equal(provider.currentSortOrder, 'name-asc');
		assert.deepEqual(
			(await provider.getChildren(roots[0])).map((item) => item.label),
			['Alpha', 'Zulu'],
		);
		assert.deepEqual(
			(await provider.getChildren(roots[1])).map((item) => item.label),
			['Bravo', 'Delta'],
		);
		subscription.dispose();
	});

	test('sort picker marks the current order and the command applies and persists a selection', async () => {
		const items = createSessionExplorerSortQuickPickItems('name-desc');
		assert.deepEqual(items.map((item) => item.label), [
			'Date: Newest First',
			'Date: Oldest First',
			'Session Name: A to Z',
			'Session Name: Z to A',
		]);
		assert.deepEqual(
			items.filter((item) => item.description === 'Current').map((item) => item.sortOrder),
			['name-desc'],
		);

		let sortOrder = DEFAULT_SESSION_EXPLORER_SORT_ORDER;
		let persistedSortOrder: string | undefined;
		await runSortSessionExplorerCommand({
			getSortOrder: () => sortOrder,
			showQuickPick: async (quickPickItems, options) => {
				assert.equal(options.placeHolder, 'Sort saved sessions by');
				assert.equal(quickPickItems[0]?.description, 'Current');
				return quickPickItems.find((item) => item.sortOrder === 'name-asc');
			},
			setSortOrder: (selectedSortOrder) => {
				sortOrder = selectedSortOrder;
			},
			persistSortOrder: async (selectedSortOrder) => {
				persistedSortOrder = selectedSortOrder;
			},
		});

		assert.equal(sortOrder, 'name-asc');
		assert.equal(persistedSortOrder, 'name-asc');
	});

	test('sort command leaves the current order unchanged when the picker is cancelled', async () => {
		let changed = false;
		await runSortSessionExplorerCommand({
			getSortOrder: () => 'saved-desc',
			showQuickPick: async () => undefined,
			setSortOrder: () => {
				changed = true;
			},
			persistSortOrder: async () => {
				changed = true;
			},
		});

		assert.equal(changed, false);
		assert.equal(isSessionExplorerSortOrder('saved-asc'), true);
		assert.equal(isSessionExplorerSortOrder('invalid'), false);
	});

	test('refreshes when an external agent writes the analysis or harvest index', async () => {
		// Exercises the real VS Code file watcher, which needs an existing directory.
		const storageDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'session-explorer-index-watch-'));
		let resolveRefresh: () => void = () => undefined;
		const waitForRefresh = (): Promise<void> => new Promise((resolve, reject) => {
			const timeout = setTimeout(() => reject(new Error('The session explorer was not refreshed.')), 8000);
			resolveRefresh = () => {
				clearTimeout(timeout);
				resolve();
			};
		});
		const registration = registerSessionExplorerStatusIndexRefresh(() => resolveRefresh(), {
			getWorkspaceFolders: () => [{ uri: vscode.Uri.file(storageDirectory), name: 'watched', index: 0 }],
			getStoragePath: () => storageDirectory,
		});
		try {
			// The watcher starts asynchronously, so let it settle before writing.
			await new Promise((resolve) => setTimeout(resolve, 1000));
			for (const directory of ['analysis', 'harvest']) {
				const refreshed = waitForRefresh();
				await fs.mkdir(path.join(storageDirectory, directory));
				await fs.writeFile(path.join(storageDirectory, directory, 'index.json'), '{}', 'utf8');
				await refreshed;
			}
		} finally {
			registration.dispose();
			await fs.rm(storageDirectory, { recursive: true, force: true });
		}
	}).timeout(20000);

	test('status index watching groups bursts, follows storage changes, and stops on dispose', async () => {
		const active = new Map<string, () => void>();
		let storageDirectory = 'first';
		let storageChanged: () => void = () => undefined;
		let refreshCount = 0;
		const folder = { uri: vscode.Uri.file('/workspace'), name: 'workspace', index: 0 };
		const invalidFolder = { uri: vscode.Uri.file('/invalid'), name: 'invalid', index: 1 };
		const registration = registerSessionExplorerStatusIndexRefresh(() => { refreshCount += 1; }, {
			getWorkspaceFolders: () => [invalidFolder, folder],
			getStoragePath: (workspaceFolder) => {
				if (workspaceFolder === invalidFolder) {
					throw new Error('invalid storagePath');
				}
				return storageDirectory;
			},
			watchFile: (directory, glob, onChange) => {
				const key = `${directory}/${glob}`;
				active.set(key, onChange);
				return new vscode.Disposable(() => active.delete(key));
			},
			onDidChangeWorkspaceFolders: () => new vscode.Disposable(() => undefined),
			onDidChangeStoragePath: (listener) => {
				storageChanged = listener;
				return new vscode.Disposable(() => undefined);
			},
			refreshDelayMs: 10,
		});
		const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 60));

		assert.deepEqual([...active.keys()], ['first/analysis/index.json', 'first/harvest/index.json']);
		active.get('first/analysis/index.json')?.();
		active.get('first/analysis/index.json')?.();
		active.get('first/harvest/index.json')?.();
		await settle();
		assert.equal(refreshCount, 1);

		storageDirectory = 'second';
		storageChanged();
		assert.deepEqual([...active.keys()], ['second/analysis/index.json', 'second/harvest/index.json']);

		active.get('second/analysis/index.json')?.();
		registration.dispose();
		await settle();
		assert.equal(refreshCount, 1);
		assert.equal(active.size, 0);
	});

	test('registerSessionExplorerVisibilityRefresh refreshes when the view becomes visible', () => {
		let listener: ((event: { visible: boolean }) => void) | undefined;
		let disposed = false;
		let refreshCount = 0;

		const registration = registerSessionExplorerVisibilityRefresh(
			{
				onDidChangeVisibility: (nextListener) => {
					listener = nextListener;
					return { dispose: () => { disposed = true; } } as vscode.Disposable;
				},
			},
			() => {
				refreshCount += 1;
			},
		);

		assert.notEqual(listener, undefined);
		listener?.({ visible: true });
		assert.equal(refreshCount, 1);

		listener?.({ visible: false });
		assert.equal(refreshCount, 1);

		listener?.({ visible: true });
		assert.equal(refreshCount, 2);

		registration.dispose();
		assert.equal(disposed, true);
	});

	test('session leaf nodes get unique ids even when titles collide', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Same Title', 'first.json', '2026-04-12T10:00:00.000Z'),
				createSession('Same Title', 'second.json', '2026-04-12T11:00:00.000Z'),
			],
		});

		const rootNodes = await provider.getChildren();
		const childNodes = await provider.getChildren(rootNodes[0] as SessionExplorerWorkspaceItem);

		assert.equal(childNodes.length, 2);
		assert.notEqual(childNodes[0]?.id, undefined);
		assert.notEqual(childNodes[0]?.id, childNodes[1]?.id);
	});

	test('inline analysis actions expose state-specific tooltip titles', async () => {
		const manifest = await readPackageManifest();
		const analyzeCommand = manifest.contributes.commands.find(
			(contribution) => contribution.command === ANALYZE_SESSION_FROM_EXPLORER_COMMAND,
		);
		const reanalyzeCommand = manifest.contributes.commands.find(
			(contribution) => contribution.command === REANALYZE_SESSION_FROM_EXPLORER_COMMAND,
		);
		const implementCommand = manifest.contributes.commands.find(
			(contribution) => contribution.command === IMPLEMENT_ANALYSIS_FROM_EXPLORER_COMMAND,
		);
		assert.equal(analyzeCommand?.title, 'Analyze This Session');
		assert.equal(reanalyzeCommand?.title, 'Reanalyze This Session');
		assert.equal(implementCommand?.title, 'Implement Analysis');
		assert.equal(implementCommand?.icon, '$(rocket)');
		assert.notEqual(implementCommand?.icon, analyzeCommand?.icon);

		// The shared inline@4 slot shows Analyze on unanalyzed rows and Implement on analyzed rows.
		const inlineActions = (manifest.contributes.menus['view/item/context'] ?? []).filter(
			(contribution) => contribution.group === 'inline@4',
		);
		assert.deepEqual(
			inlineActions.map((contribution) => [contribution.command, contribution.when]),
			[
				[
					ANALYZE_SESSION_FROM_EXPLORER_COMMAND,
					'view == session-control.sessionExplorer && viewItem == session-control.session',
				],
				[
					IMPLEMENT_ANALYSIS_FROM_EXPLORER_COMMAND,
					'view == session-control.sessionExplorer && viewItem == session-control.session.analyzed',
				],
			],
		);

		const commandPalette = manifest.contributes.menus.commandPalette ?? [];
		for (const command of [
			ANALYZE_SESSION_FROM_EXPLORER_COMMAND,
			REANALYZE_SESSION_FROM_EXPLORER_COMMAND,
			IMPLEMENT_ANALYSIS_FROM_EXPLORER_COMMAND,
		]) {
			assert.equal(commandPalette.find((contribution) => contribution.command === command)?.when, 'false', command);
		}
	});

	test('Reanalyze This Session is a right-click only action on analyzed sessions', async () => {
		const manifest = await readPackageManifest();
		const actions = (manifest.contributes.menus['view/item/context'] ?? []).filter(
			(candidate) => candidate.command === REANALYZE_SESSION_FROM_EXPLORER_COMMAND,
		);
		assert.equal(actions.length, 1);
		assert.equal(
			actions[0]?.when,
			'view == session-control.sessionExplorer && viewItem == session-control.session.analyzed',
		);
		assert.equal(actions[0]?.group, '2_analysis@1');
	});

	test('Resume in Chat is an inline explorer action hidden from the palette', async () => {
		const manifest = await readPackageManifest();
		const command = 'session-control.resumeSessionFromExplorer';
		const contribution = manifest.contributes.commands.find((candidate) => candidate.command === command);
		assert.equal(contribution?.title, 'Resume in Chat');
		assert.equal(contribution?.icon, '$(debug-start)');

		const actions = (manifest.contributes.menus['view/item/context'] ?? []).filter(
			(candidate) => candidate.command === command,
		);
		assert.equal(actions.length, 1);
		assert.equal(
			actions[0]?.when,
			'view == session-control.sessionExplorer && viewItem =~ /^session-control\\.session/',
		);
		assert.equal(actions[0]?.group, 'inline@2');

		const hidden = (manifest.contributes.menus.commandPalette ?? []).find((candidate) => candidate.command === command);
		assert.equal(hidden?.when, 'false');
	});

	test('Continue This Session In... is an inline explorer action hidden from the palette', async () => {
		const manifest = await readPackageManifest();
		const command = 'session-control.continueSessionFromExplorer';
		const contribution = manifest.contributes.commands.find((candidate) => candidate.command === command);
		assert.equal(contribution?.title, 'Continue This Session In...');
		assert.equal(contribution?.icon, '$(arrow-swap)');

		const actions = (manifest.contributes.menus['view/item/context'] ?? []).filter(
			(candidate) => candidate.command === command,
		);
		assert.equal(actions.length, 1);
		assert.equal(
			actions[0]?.when,
			'view == session-control.sessionExplorer && viewItem =~ /^session-control\\.session/',
		);
		assert.equal(actions[0]?.group, 'inline@3');

		const hidden = (manifest.contributes.menus.commandPalette ?? []).find((candidate) => candidate.command === command);
		assert.equal(hidden?.when, 'false');

		const viewerContinue = manifest.contributes.commands.find(
			(candidate) => candidate.command === 'session-control.continueSessionWithProvider',
		);
		assert.equal(viewerContinue?.title, 'Continue This Session In...');
		assert.equal(viewerContinue?.icon, '$(arrow-swap)');
		const viewerTitleAction = (manifest.contributes.menus['editor/title'] ?? []).find(
			(candidate) => candidate.command === 'session-control.continueSessionWithProvider',
		);
		assert.equal(viewerTitleAction?.when, "activeWebviewPanelId == 'session-control.sessionViewer'");
		assert.equal(viewerTitleAction?.group, 'navigation');
	});

	test('empty Saved Sessions view shows welcome links with a license-gated upgrade line', async () => {
		const manifest = await readPackageManifest();
		const welcome = (manifest.contributes.viewsWelcome ?? []).filter(
			(entry) => entry.view === 'session-control.sessionExplorer',
		);
		const registered = new Set(manifest.contributes.commands.map((contribution) => contribution.command));
		const linkedCommands = welcome.flatMap((entry) =>
			[...entry.contents.matchAll(/\(command:([^)]+)\)/g)].map((match) => match[1]),
		);
		assert.deepEqual(linkedCommands, [
			'session-control.saveSessionFromProvider',
			'session-control.toggleAutoSave',
			'session-control.upgradeToPro',
		]);
		for (const command of linkedCommands) {
			assert.ok(registered.has(command as string), `${command} is not a contributed command`);
		}

		const upgradeEntries = welcome.filter((entry) => entry.contents.includes('command:session-control.upgradeToPro'));
		assert.equal(upgradeEntries.length, 1);
		assert.equal(upgradeEntries[0]?.when, '!session-control.hasProLicense');
		assert.ok(
			welcome.filter((entry) => entry !== upgradeEntries[0]).every((entry) => entry.when === undefined),
		);
	});

	test('Implement Analysis is an inline and right-click action scoped to analyzed sessions', async () => {
		const manifest = await readPackageManifest();
		const command = IMPLEMENT_ANALYSIS_FROM_EXPLORER_COMMAND;
		const contribution = manifest.contributes.commands.find((candidate) => candidate.command === command);
		assert.equal(contribution?.title, 'Implement Analysis');

		const actions = (manifest.contributes.menus['view/item/context'] ?? []).filter(
			(candidate) => candidate.command === command,
		);
		assert.deepEqual(
			actions.map((action) => action.group),
			['inline@4', '2_analysis@2'],
		);
		for (const action of actions) {
			assert.equal(
				action.when,
				'view == session-control.sessionExplorer && viewItem == session-control.session.analyzed',
			);
		}

		const hidden = (manifest.contributes.menus.commandPalette ?? []).find((candidate) => candidate.command === command);
		assert.equal(hidden?.when, 'false');
	});

	test('sort action is contributed to the Saved Sessions toolbar', async () => {
		const manifest = await readPackageManifest();
		const sortCommand = manifest.contributes.commands.find(
			(contribution) => contribution.command === SORT_SESSION_EXPLORER_COMMAND,
		);
		assert.equal(sortCommand?.title, 'Sort Saved Sessions...');
		assert.equal(sortCommand?.icon, '$(list-ordered)');

		const titleActions = manifest.contributes.menus['view/title'] ?? [];
		const refreshAction = titleActions.find(
			(contribution) => contribution.command === 'session-control.refreshSessionExplorer',
		);
		const sortAction = titleActions.find(
			(contribution) => contribution.command === SORT_SESSION_EXPLORER_COMMAND,
		);
		assert.equal(refreshAction?.group, 'navigation@1');
		assert.equal(sortAction?.when, 'view == session-control.sessionExplorer');
		assert.equal(sortAction?.group, 'navigation@2');
	});

	test('Pro session search is contributed to the Saved Sessions toolbar only', async () => {
		const manifest = await readPackageManifest();
		const searchCommand = manifest.contributes.commands.find(
			(contribution) => contribution.command === PRO_SEARCH_SESSIONS_COMMAND,
		);
		assert.equal(searchCommand?.title, 'Search Saved Sessions (All Workspaces)');
		assert.equal(searchCommand?.icon, '$(search)');

		const titleActions = manifest.contributes.menus['view/title'] ?? [];
		const searchActions = titleActions.filter(
			(contribution) => contribution.command === PRO_SEARCH_SESSIONS_COMMAND,
		);
		assert.equal(searchActions.length, 1);
		assert.equal(searchActions[0]?.when, 'view == session-control.sessionExplorer && session-control.proFeaturesLoaded');
		assert.equal(searchActions[0]?.group, 'navigation@3');

		// Every other view/title action stays pinned to the Saved Sessions view,
		// so no other view's title bar gains the Pro search button.
		// A `false && ` prefix hides an action until its Pro release ships.
		for (const contribution of titleActions) {
			assert.match(contribution.when ?? '', /^(false && )?view == session-control\.sessionExplorer( && session-control\.proFeaturesLoaded| && !session-control\.hasProLicense)?$/);
		}

		// The gated command keeps its Command Palette entry and must not appear
		// as a saved-session row action.
		const itemActions = manifest.contributes.menus['view/item/context'] ?? [];
		assert.equal(
			itemActions.some((contribution) => contribution.command === PRO_SEARCH_SESSIONS_COMMAND),
			false,
		);
	});

	test('Pro control-file exporter is a per-session context action hidden from the palette', async () => {
		const manifest = await readPackageManifest();
		const exportCommand = manifest.contributes.commands.find(
			(contribution) => contribution.command === PRO_EXPORT_SESSION_TO_CONTROL_FILE_COMMAND,
		);
		assert.equal(exportCommand?.title, 'Export Session to AI Control File...');

		const itemActions = (manifest.contributes.menus['view/item/context'] ?? []).filter(
			(contribution) => contribution.command === PRO_EXPORT_SESSION_TO_CONTROL_FILE_COMMAND,
		);
		assert.equal(itemActions.length, 1);
		assert.equal(
			itemActions[0]?.when,
			'view == session-control.sessionExplorer && viewItem =~ /^session-control\\.session/ && session-control.proFeaturesLoaded',
		);
		// Context-menu group, not inline, so the row's inline icons stay unchanged.
		assert.equal(itemActions[0]?.group?.startsWith('inline'), false);

		// The exporter needs a session argument, so the palette entry is hidden.
		const paletteEntries = (manifest.contributes.menus.commandPalette ?? []).filter(
			(contribution) => contribution.command === PRO_EXPORT_SESSION_TO_CONTROL_FILE_COMMAND,
		);
		assert.equal(paletteEntries.length, 1);
		assert.equal(paletteEntries[0]?.when, 'false');

		const titleActions = manifest.contributes.menus['view/title'] ?? [];
		assert.equal(
			titleActions.some((contribution) => contribution.command === PRO_EXPORT_SESSION_TO_CONTROL_FILE_COMMAND),
			false,
		);
	});

	test('Pro Git sync push and pull are Saved Sessions title actions and palette commands', async () => {
		const manifest = await readPackageManifest();
		const commandById = new Map(
			manifest.contributes.commands.map((contribution) => [contribution.command, contribution]),
		);
		assert.equal(commandById.get(PRO_GIT_SYNC_PUSH_COMMAND)?.title, 'Push Saved Sessions to Git');
		assert.equal(commandById.get(PRO_GIT_SYNC_PULL_COMMAND)?.title, 'Pull Saved Sessions from Git');

		const titleActions = manifest.contributes.menus['view/title'] ?? [];
		const paletteEntries = manifest.contributes.menus.commandPalette ?? [];
		const itemActions = manifest.contributes.menus['view/item/context'] ?? [];
		for (const commandId of [PRO_GIT_SYNC_PUSH_COMMAND, PRO_GIT_SYNC_PULL_COMMAND]) {
			const actions = titleActions.filter((contribution) => contribution.command === commandId);
			assert.equal(actions.length, 1, commandId);
			assert.equal(actions[0]?.when, 'view == session-control.sessionExplorer && session-control.proFeaturesLoaded', commandId);
			// Overflow menu, so the toolbar keeps refresh, sort, and search only.
			assert.equal(actions[0]?.group?.startsWith('navigation'), false, commandId);

			const palette = paletteEntries.filter((contribution) => contribution.command === commandId);
			assert.equal(palette.length, 1, commandId);
			assert.equal(palette[0]?.when, undefined, commandId);

			assert.equal(itemActions.some((contribution) => contribution.command === commandId), false, commandId);
		}
	});

	test('Pro Git sync settings use machine scope for the remote and resource scope for the workspace key', async () => {
		const manifest = await readPackageManifest();
		const properties = manifest.contributes.configuration.properties;

		assert.equal(properties['session-control-pro.gitSync.remoteUrl']?.type, 'string');
		assert.equal(properties['session-control-pro.gitSync.remoteUrl']?.default, '');
		assert.equal(properties['session-control-pro.gitSync.remoteUrl']?.scope, 'machine');
		assert.equal(properties['session-control-pro.gitSync.branch']?.type, 'string');
		assert.equal(properties['session-control-pro.gitSync.branch']?.default, 'main');
		assert.equal(properties['session-control-pro.gitSync.branch']?.scope, 'machine');
		assert.equal(properties['session-control-pro.gitSync.workspaceKey']?.type, 'string');
		assert.equal(properties['session-control-pro.gitSync.workspaceKey']?.default, '');
		assert.equal(properties['session-control-pro.gitSync.workspaceKey']?.scope, 'resource');
	});

	test('Pro AI skills sync is a palette command and a Saved Sessions overflow action', async () => {
		const manifest = await readPackageManifest();
		const syncCommand = manifest.contributes.commands.find(
			(contribution) => contribution.command === PRO_SYNC_AI_SKILLS_COMMAND,
		);
		assert.equal(syncCommand?.title, 'Sync AI Skills Across Assistants');

		const paletteEntries = (manifest.contributes.menus.commandPalette ?? []).filter(
			(contribution) => contribution.command === PRO_SYNC_AI_SKILLS_COMMAND,
		);
		assert.equal(paletteEntries.length, 1);
		assert.equal(paletteEntries[0]?.when, undefined);

		const titleActions = (manifest.contributes.menus['view/title'] ?? []).filter(
			(contribution) => contribution.command === PRO_SYNC_AI_SKILLS_COMMAND,
		);
		assert.equal(titleActions.length, 1);
		assert.equal(titleActions[0]?.when, 'view == session-control.sessionExplorer && session-control.proFeaturesLoaded');
		assert.equal(titleActions[0]?.group, '4_knowledge@2');

		const itemActions = manifest.contributes.menus['view/item/context'] ?? [];
		assert.equal(itemActions.some((contribution) => contribution.command === PRO_SYNC_AI_SKILLS_COMMAND), false);
	});

	test('Saved Sessions overflow menu orders analysis, auto-save, knowledge, Git sync, then Pro purchase groups', async () => {
		const manifest = await readPackageManifest();
		const titleActions = manifest.contributes.menus['view/title'] ?? [];
		const overflow = titleActions
			.filter((contribution) => !contribution.group?.startsWith('navigation'))
			.map((contribution) => ({ command: contribution.command, group: contribution.group ?? '', when: contribution.when }))
			.sort((left, right) => {
				const [leftGroup = '', leftOrder = '0'] = left.group.split('@');
				const [rightGroup = '', rightOrder = '0'] = right.group.split('@');
				return leftGroup.localeCompare(rightGroup) || Number(leftOrder) - Number(rightOrder);
			});

		const proLoaded = 'view == session-control.sessionExplorer && session-control.proFeaturesLoaded';
		const unlicensed = 'view == session-control.sessionExplorer && !session-control.hasProLicense';
		assert.deepEqual(overflow, [
			{ command: 'session-control.analyzeSavedChats', group: '2_analysis@1', when: 'view == session-control.sessionExplorer' },
			{ command: 'session-control.implementLatestAnalysis', group: '2_analysis@2', when: 'view == session-control.sessionExplorer' },
			{ command: 'session-control.diagnoseAutoSave', group: '3_autosave@2', when: 'view == session-control.sessionExplorer' },
			{ command: 'session-control.cleanupOrphanedParts', group: '3_autosave@3', when: 'view == session-control.sessionExplorer' },
			{ command: 'session-control-pro.harvestKnowledge', group: '4_knowledge@1', when: proLoaded },
			{ command: PRO_SYNC_AI_SKILLS_COMMAND, group: '4_knowledge@2', when: proLoaded },
			{ command: 'session-control-pro.prepareKnowledgeMaintenance', group: '4_knowledge@3', when: proLoaded },
			{ command: PRO_GIT_SYNC_PUSH_COMMAND, group: '5_gitSync@1', when: proLoaded },
			{ command: PRO_GIT_SYNC_PULL_COMMAND, group: '5_gitSync@2', when: proLoaded },
			{ command: 'session-control.upgradeToPro', group: '9_pro@1', when: unlicensed },
			{ command: 'session-control.enterProLicenseKey', group: '9_pro@2', when: unlicensed },
		]);
	});

	test('Word document harvest is an Explorer context action on .docx files when Pro is loaded', async () => {
		const manifest = await readPackageManifest();
		const explorerActions = (manifest.contributes.menus['explorer/context'] ?? []).filter(
			(contribution) => contribution.command === 'session-control-pro.harvestDocument',
		);
		assert.equal(explorerActions.length, 1);
		assert.equal(explorerActions[0]?.when, 'resourceExtname == .docx && session-control.proFeaturesLoaded');
		assert.equal(explorerActions[0]?.group, '7_session-control@1');
	});

	test('inline session actions use compact icons and keep delete rightmost', async () => {
		const manifest = await readPackageManifest();
		const commandById = new Map(
			manifest.contributes.commands.map((contribution) => [contribution.command, contribution]),
		);
		const inlineActions = (manifest.contributes.menus['view/item/context'] ?? []).filter(
			(contribution) => contribution.group?.startsWith('inline'),
		);
		const actionById = new Map(
			inlineActions.map((contribution) => [contribution.command, contribution]),
		);

		const openCommand = commandById.get('session-control.openSessionFromExplorer');
		assert.equal(openCommand?.title, 'Open Saved Session');
		assert.equal(openCommand?.icon, '$(open-preview)');
		assert.equal(commandById.get(ANALYZE_SESSION_FROM_EXPLORER_COMMAND)?.icon, '$(search-sparkle)');
		assert.equal(commandById.get(IMPLEMENT_ANALYSIS_FROM_EXPLORER_COMMAND)?.icon, '$(rocket)');
		assert.equal(commandById.get('session-control-pro.harvestSessionFromExplorer')?.icon, '$(book)');
		assert.equal(commandById.get('session-control.deleteSessionFromExplorer')?.icon, '$(trash)');

		assert.equal(actionById.get('session-control.openSessionFromExplorer')?.group, 'inline@1');
		assert.equal(actionById.get('session-control.resumeSessionFromExplorer')?.group, 'inline@2');
		assert.equal(actionById.get('session-control.continueSessionFromExplorer')?.group, 'inline@3');
		assert.equal(actionById.get(ANALYZE_SESSION_FROM_EXPLORER_COMMAND)?.group, 'inline@4');
		assert.equal(actionById.get(IMPLEMENT_ANALYSIS_FROM_EXPLORER_COMMAND)?.group, 'inline@4');
		assert.equal(actionById.has(REANALYZE_SESSION_FROM_EXPLORER_COMMAND), false);
		assert.equal(actionById.get('session-control-pro.harvestSessionFromExplorer')?.group, 'inline@5');
		assert.equal(actionById.get('session-control.deleteSessionFromExplorer')?.group, 'inline@6');

		assert.equal(commandById.get('session-control.resumeSessionFromExplorer')?.icon, '$(debug-start)');
		assert.equal(commandById.get('session-control.resumeSessionFromExplorer')?.title, 'Resume in Chat');
		assert.equal(commandById.get('session-control.continueSessionFromExplorer')?.icon, '$(arrow-swap)');
		assert.equal(commandById.get('session-control.continueSessionFromExplorer')?.title, 'Continue This Session In...');

		const sessionActionContext = 'view == session-control.sessionExplorer && viewItem =~ /^session-control\\.session/';
		assert.equal(actionById.get('session-control.openSessionFromExplorer')?.when, sessionActionContext);
		assert.equal(actionById.get('session-control.resumeSessionFromExplorer')?.when, sessionActionContext);
		assert.equal(actionById.get('session-control.continueSessionFromExplorer')?.when, sessionActionContext);
		assert.equal(actionById.get('session-control.deleteSessionFromExplorer')?.when, sessionActionContext);

		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const session = createSession('Keyboard Session', 'keyboard.json', '2026-04-12T10:00:00.000Z');
		const item = new SessionExplorerSessionItem(createGroup(alpha, [session]), session);
		assert.equal(item.command?.command, 'session-control.openSessionFromExplorer');
		assert.equal(item.command?.title, 'Open Saved Session');
		assert.equal(item.command?.arguments?.[0], item);
	});

	test('inline session actions are mirrored into the right-click menu', async () => {
		const manifest = await readPackageManifest();
		const itemActions = manifest.contributes.menus['view/item/context'] ?? [];
		const sessionActionContext = 'view == session-control.sessionExplorer && viewItem =~ /^session-control\\.session/';
		const expected: Array<[string, string]> = [
			['session-control.openSessionFromExplorer', '1_open@1'],
			[ANALYZE_SESSION_FROM_EXPLORER_COMMAND, '2_analysis@1'],
			[IMPLEMENT_ANALYSIS_FROM_EXPLORER_COMMAND, '2_analysis@2'],
			['session-control-pro.harvestSessionFromExplorer', 'pro@2'],
			['session-control.deleteSessionFromExplorer', '9_delete@1'],
		];
		for (const [commandId, group] of expected) {
			const actions = itemActions.filter((contribution) => contribution.command === commandId);
			// One inline icon plus one right-click entry with the same visibility.
			assert.equal(actions.length, 2, commandId);
			const inline = actions.find((contribution) => contribution.group?.startsWith('inline'));
			const contextMenu = actions.find((contribution) => contribution.group === group);
			assert.ok(inline, commandId);
			assert.ok(contextMenu, commandId);
			assert.equal(contextMenu?.when, inline?.when, commandId);
		}
		assert.equal(
			itemActions.find((contribution) => contribution.group === '1_open@1')?.when,
			sessionActionContext,
		);
		assert.match(
			itemActions.find((contribution) => contribution.group === 'pro@2')?.when ?? '',
			/&& session-control\.proFeaturesLoaded$/,
		);
	});

	test('both inline analysis command variants run the shared single-session handler', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const unanalyzedSession = createSession(
			'Unanalyzed Session',
			'unanalyzed.json',
			'2026-04-12T10:00:00.000Z',
			'session-1',
		);
		const analyzedSession = createSession(
			'Analyzed Session',
			'analyzed.json',
			'2026-04-12T11:00:00.000Z',
			'session-2',
		);
		const unanalyzedItem = new SessionExplorerSessionItem(
			createGroup(alpha, [unanalyzedSession]),
			unanalyzedSession,
		);
		const analyzedItem = new SessionExplorerSessionItem(
			createGroup(alpha, [analyzedSession], [
				createAnalyzedEntry({ sessionId: analyzedSession.id }),
			]),
			analyzedSession,
		);
		const handlers = new Map<
			string,
			(item: SessionExplorerSessionItem | undefined) => Promise<void>
		>();
		const handledItems: SessionExplorerSessionItem[] = [];

		const registrations = registerSessionExplorerAnalysisCommands(
			(command, handler) => {
				handlers.set(command, handler);
				return {
					dispose: () => {
						handlers.delete(command);
					},
				};
			},
			async (item) => {
				if (item) {
					handledItems.push(item);
				}
			},
		);

		assert.equal(unanalyzedItem.contextValue, 'session-control.session');
		assert.equal(analyzedItem.contextValue, 'session-control.session.analyzed');
		assert.equal(
			handlers.get(ANALYZE_SESSION_FROM_EXPLORER_COMMAND),
			handlers.get(REANALYZE_SESSION_FROM_EXPLORER_COMMAND),
		);

		await handlers.get(ANALYZE_SESSION_FROM_EXPLORER_COMMAND)?.(unanalyzedItem);
		await handlers.get(REANALYZE_SESSION_FROM_EXPLORER_COMMAND)?.(analyzedItem);
		assert.deepEqual(handledItems, [unanalyzedItem, analyzedItem]);

		for (const registration of registrations) {
			registration.dispose();
		}
	});

	test('analyzed session shows the analyzed indicator and date in the tooltip', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Analyzed Session', 'analyzed.json', KNOWN_LOCAL_SAVED_AT, 'session-1'),
			],
			readAnalysisIndex: async () => createAnalysisIndex([
				createAnalyzedEntry({ sessionId: 'session-1', rootFileName: 'analyzed.json' }),
			]),
		});

		const items = await getSessionItems(provider);
		assert.equal(items.length, 1);
		assert.equal(items[0]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns · analyzed`);
		assert.equal(String(items[0]?.tooltip).includes('Analyzed: 2026-04-13T09:00:00.000Z'), true);
		assert.equal(String(items[0]?.tooltip).includes('Harvested:'), false);
		assert.equal((items[0]?.iconPath as vscode.ThemeIcon).id, 'graph');
		assert.equal(items[0]?.contextValue, 'session-control.session.analyzed');
	});

	test('triaged sessions show triage signals in the tooltip', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Ranked Session', 'ranked.json', KNOWN_LOCAL_SAVED_AT, 'session-1'),
				createSession('Skipped Session', 'skipped.json', KNOWN_LOCAL_SAVED_AT, 'session-2'),
				createSession('Untriaged Session', 'untriaged.json', KNOWN_LOCAL_SAVED_AT, 'session-3'),
			],
			readAnalysisIndex: async () => ({
				...createAnalysisIndex([]),
				triagedSessions: [
					{
						fingerprint: 'fingerprint-1',
						sessionId: 'session-1',
						triagedAt: '2026-04-13T09:00:00.000Z',
						skipped: false,
						priority: 0.625,
						signals: { friction: 2, toolFailureLoops: 1, instructionViolation: 0.4, controlFileLesson: 0.75, trivial: 0.1 },
					},
					{
						fingerprint: 'fingerprint-2',
						sessionId: 'session-2',
						triagedAt: '2026-04-13T09:00:00.000Z',
						skipped: true,
						signals: { trivial: 0.9 },
					},
				],
			}),
		});

		const items = await getSessionItems(provider);
		const tooltipFor = (title: string) => String(items.find((item) => item.label === title)?.tooltip);
		assert.equal(tooltipFor('Ranked Session').includes('Triage: priority 63%'), true);
		assert.equal(
			tooltipFor('Ranked Session').includes('Friction 2/3 · Tool failure loops 1/3 · Instruction violation 40% · Control-file lesson 75% · Trivial 10%'),
			true,
		);
		assert.equal(tooltipFor('Skipped Session').includes('Triage: skipped as low-signal'), true);
		assert.equal(tooltipFor('Skipped Session').includes('Trivial 90%'), true);
		assert.equal(tooltipFor('Untriaged Session').includes('Triage:'), false);
	});

	test('harvested session shows the harvested badge and date in the tooltip', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Harvested Session', 'harvested.json', KNOWN_LOCAL_SAVED_AT, 'session-1'),
			],
			readAnalysisIndex: async () => null,
			readHarvestIndex: async () => createHarvestIndex([
				createHarvestedEntry({ sessionId: 'session-1' }),
			]),
		});

		const items = await getSessionItems(provider);
		assert.equal(items.length, 1);
		assert.equal(items[0]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns · harvested`);
		assert.equal(String(items[0]?.tooltip).includes('Harvested: 2026-04-14T09:00:00.000Z'), true);
		assert.equal(String(items[0]?.tooltip).includes('Analyzed:'), false);
		assert.equal((items[0]?.iconPath as vscode.ThemeIcon).id, 'book');
	});

	test('analyzed and harvested session shows both badges', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Processed Session', 'processed.json', KNOWN_LOCAL_SAVED_AT, 'session-1'),
			],
			readAnalysisIndex: async () => createAnalysisIndex([
				createAnalyzedEntry({ sessionId: 'session-1' }),
			]),
			readHarvestIndex: async () => createHarvestIndex([
				createHarvestedEntry({ sessionId: 'session-1' }),
			]),
		});

		const items = await getSessionItems(provider);
		assert.equal(items.length, 1);
		assert.equal(items[0]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns · analyzed · harvested`);
		const tooltip = String(items[0]?.tooltip);
		assert.equal(tooltip.includes('Analyzed: 2026-04-13T09:00:00.000Z'), true);
		assert.equal(tooltip.includes('Harvested: 2026-04-14T09:00:00.000Z'), true);
		assert.equal((items[0]?.iconPath as vscode.ThemeIcon).id, 'library');
	});

	test('unanalyzed session renders without an indicator', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Plain Session', 'plain.json', KNOWN_LOCAL_SAVED_AT, 'session-2'),
			],
			readAnalysisIndex: async () => createAnalysisIndex([
				createAnalyzedEntry({ sessionId: 'other-session', rootFileName: 'other.json' }),
			]),
			readHarvestIndex: async () => createHarvestIndex([
				createHarvestedEntry({ sessionId: 'other-session' }),
			]),
		});

		const items = await getSessionItems(provider);
		assert.equal(items.length, 1);
		assert.equal(items[0]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns`);
		assert.equal(items[0]?.tooltip, `${KNOWN_LOCAL_SAVED_AT}\nplain.json`);
		const icon = items[0]?.iconPath as vscode.ThemeIcon;
		assert.equal(icon.id, 'comment-discussion');
		assert.equal(icon.color, undefined);
		assert.equal(items[0]?.contextValue, 'session-control.session');
	});

	test('missing analysis and harvest indexes render the tree without indicators', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Plain Session', 'plain.json', KNOWN_LOCAL_SAVED_AT),
			],
			readAnalysisIndex: async () => null,
			readHarvestIndex: async () => null,
		});

		const items = await getSessionItems(provider);
		assert.equal(items.length, 1);
		assert.equal(items[0]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns`);
	});

	test('multi-part saves sharing a session id are all marked analyzed', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [
				createSession('Split Session', 'split.json', KNOWN_LOCAL_SAVED_AT, 'shared-id'),
				createSession('Split Session', 'split.part2.json', KNOWN_LOCAL_SAVED_AT, 'shared-id'),
			],
			readAnalysisIndex: async () => createAnalysisIndex([
				createAnalyzedEntry({ sessionId: 'shared-id', rootFileName: 'split.json' }),
			]),
			readHarvestIndex: async () => createHarvestIndex([
				createHarvestedEntry({ sessionId: 'shared-id' }),
			]),
		});

		const items = await getSessionItems(provider);
		assert.equal(items.length, 2);
		assert.equal(items[0]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns · analyzed · harvested`);
		assert.equal(items[1]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns · analyzed · harvested`);
	});

	test('analyzed status is resolved per workspace storage directory', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const beta = createWorkspaceFolder('C:/beta', 'beta', 1);
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha, beta],
			getStoragePath: (workspaceFolder) => `${workspaceFolder.uri.fsPath}/.chat`,
			listSessions: async () => [
				createSession('Shared Session', 'shared.json', KNOWN_LOCAL_SAVED_AT, 'session-1'),
			],
			readAnalysisIndex: async (storageDirectory) => storageDirectory.includes('alpha')
				? createAnalysisIndex([createAnalyzedEntry({ sessionId: 'session-1' })])
				: null,
			readHarvestIndex: async (storageDirectory) => storageDirectory.includes('alpha')
				? createHarvestIndex([createHarvestedEntry({ sessionId: 'session-1' })])
				: null,
		});

		const rootNodes = await provider.getChildren();
		assert.equal(rootNodes.length, 2);

		const alphaItems = await provider.getChildren(rootNodes[0] as SessionExplorerWorkspaceItem);
		const betaItems = await provider.getChildren(rootNodes[1] as SessionExplorerWorkspaceItem);
		assert.equal(alphaItems[0]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns · analyzed · harvested`);
		assert.equal(betaItems[0]?.description, `${KNOWN_LOCAL_SAVED_AT_TEXT} · 4 turns`);
		assert.equal(alphaItems[0]?.contextValue, 'session-control.session.analyzed');
		assert.equal(betaItems[0]?.contextValue, 'session-control.session');
	});

	test('refresh rereads the analysis index and changes the inline action without recreating the provider', async () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const session = createSession(
			'Newly Analyzed Session',
			'newly-analyzed.json',
			'2026-04-12T10:00:00.000Z',
			'session-1',
		);
		let analysisIndex: AnalysisIndex | null = null;
		const provider = new SessionExplorerProvider({
			getWorkspaceFolders: () => [alpha],
			getStoragePath: () => 'C:/alpha/.chat',
			listSessions: async () => [session],
			readAnalysisIndex: async () => analysisIndex,
			readHarvestIndex: async () => null,
		});
		let refreshCount = 0;
		const subscription = provider.onDidChangeTreeData(() => {
			refreshCount += 1;
		});

		let items = await getSessionItems(provider);
		assert.equal(items[0]?.contextValue, 'session-control.session');

		analysisIndex = createAnalysisIndex([
			createAnalyzedEntry({ sessionId: session.id, rootFileName: session.fileName }),
		]);
		provider.refresh();

		items = await getSessionItems(provider);
		assert.equal(refreshCount, 1);
		assert.equal(items[0]?.contextValue, 'session-control.session.analyzed');
		subscription.dispose();
	});

	test('analysis action context uses both session-id and root-file-name badge matching rules', () => {
		const alpha = createWorkspaceFolder('C:/alpha', 'alpha', 0);
		const byIdSession = createSession(
			'ID Match',
			'id-match.json',
			'2026-04-12T10:00:00.000Z',
			'id-match',
		);
		const byFileSession = createSession(
			'File Match',
			'file-match.json',
			'2026-04-12T11:00:00.000Z',
			'file-match',
		);
		const group = createGroup(alpha, [byIdSession, byFileSession], [
			createAnalyzedEntry({ sessionId: 'id-match', rootFileName: 'different.json' }),
			createAnalyzedEntry({ sessionId: 'different-id', rootFileName: 'file-match.json' }),
		]);

		const byIdItem = new SessionExplorerSessionItem(group, byIdSession);
		const byFileItem = new SessionExplorerSessionItem(group, byFileSession);
		assert.equal(String(byIdItem.description).includes('analyzed'), true);
		assert.equal(String(byFileItem.description).includes('analyzed'), true);
		assert.equal(byIdItem.contextValue, 'session-control.session.analyzed');
		assert.equal(byFileItem.contextValue, 'session-control.session.analyzed');
	});

	test('findAnalyzedEntry matches by session id or root file name and prefers the latest analysis', () => {
		const session = createSession('Session', 'root.json', '2026-04-12T10:00:00.000Z', 'session-1');

		const bySessionId = findAnalyzedEntry(
			[createAnalyzedEntry({ sessionId: 'session-1', rootFileName: 'renamed.json' })],
			session,
		);
		assert.notEqual(bySessionId, undefined);

		const byRootFileName = findAnalyzedEntry(
			[createAnalyzedEntry({ sessionId: 'other-id', rootFileName: 'root.json' })],
			session,
		);
		assert.notEqual(byRootFileName, undefined);

		const noMatch = findAnalyzedEntry(
			[createAnalyzedEntry({ sessionId: 'other-id', rootFileName: 'other.json' })],
			session,
		);
		assert.equal(noMatch, undefined);

		const latest = findAnalyzedEntry(
			[
				createAnalyzedEntry({ sessionId: 'session-1', analyzedAt: '2026-04-13T09:00:00.000Z' }),
				createAnalyzedEntry({ sessionId: 'session-1', analyzedAt: '2026-04-20T09:00:00.000Z' }),
			],
			session,
		);
		assert.equal(latest?.analyzedAt, '2026-04-20T09:00:00.000Z');
	});

	test('findHarvestedEntry matches by session id and prefers the latest harvest', () => {
		const session = createSession('Session', 'root.json', '2026-04-12T10:00:00.000Z', 'session-1');

		const noMatch = findHarvestedEntry([createHarvestedEntry({ sessionId: 'other-id' })], session);
		assert.equal(noMatch, undefined);

		const latest = findHarvestedEntry(
			[
				createHarvestedEntry({ sessionId: 'session-1', harvestedAt: '2026-04-14T09:00:00.000Z' }),
				createHarvestedEntry({ sessionId: 'session-1', harvestedAt: '2026-04-21T09:00:00.000Z' }),
			],
			session,
		);
		assert.equal(latest?.harvestedAt, '2026-04-21T09:00:00.000Z');
	});

	suite('readAnalysisIndexForExplorer', () => {
		async function withTempStorage(run: (storageDirectory: string) => Promise<void>): Promise<void> {
			const storageDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'session-explorer-analysis-'));
			try {
				await run(storageDirectory);
			} finally {
				await fs.rm(storageDirectory, { recursive: true, force: true });
			}
		}

		test('returns null when the analysis directory does not exist', async () => {
			await withTempStorage(async (storageDirectory) => {
				assert.equal(await readAnalysisIndexForExplorer(storageDirectory), null);
			});
		});

		test('returns null for unparseable or schema-invalid index files', async () => {
			await withTempStorage(async (storageDirectory) => {
				const analysisDirectory = path.join(storageDirectory, 'analysis');
				await fs.mkdir(analysisDirectory, { recursive: true });

				await fs.writeFile(path.join(analysisDirectory, 'index.json'), 'not json {', 'utf8');
				assert.equal(await readAnalysisIndexForExplorer(storageDirectory), null);

				await fs.writeFile(path.join(analysisDirectory, 'index.json'), JSON.stringify({ version: 1 }), 'utf8');
				assert.equal(await readAnalysisIndexForExplorer(storageDirectory), null);
			});
		});

		test('returns the parsed index when it is valid', async () => {
			await withTempStorage(async (storageDirectory) => {
				const analysisDirectory = path.join(storageDirectory, 'analysis');
				await fs.mkdir(analysisDirectory, { recursive: true });
				const index = createAnalysisIndex([createAnalyzedEntry()]);
				await fs.writeFile(path.join(analysisDirectory, 'index.json'), JSON.stringify(index), 'utf8');

				const parsed = await readAnalysisIndexForExplorer(storageDirectory);
				assert.equal(parsed?.analyzedSessions.length, 1);
				assert.equal(parsed?.analyzedSessions[0]?.sessionId, 'session-1');
			});
		});

		test('readHarvestIndexForExplorer falls back to null and parses valid indexes', async () => {
			await withTempStorage(async (storageDirectory) => {
				assert.equal(await readHarvestIndexForExplorer(storageDirectory), null);

				const harvestDirectory = path.join(storageDirectory, 'harvest');
				await fs.mkdir(harvestDirectory, { recursive: true });
				const indexPath = path.join(harvestDirectory, 'index.json');

				await fs.writeFile(indexPath, 'not json {', 'utf8');
				assert.equal(await readHarvestIndexForExplorer(storageDirectory), null);

				await fs.writeFile(indexPath, JSON.stringify({ version: 1, sessions: [{ sessionId: 42 }] }), 'utf8');
				assert.equal(await readHarvestIndexForExplorer(storageDirectory), null);

				// Extra Pro-owned fields on entries must be tolerated.
				await fs.writeFile(indexPath, JSON.stringify({
					version: 1,
					updatedAt: '2026-04-14T09:00:00.000Z',
					sessions: [{
						sessionId: 'session-1',
						harvestedAt: '2026-04-14T09:00:00.000Z',
						fingerprint: 'fingerprint-1',
						bundlePath: 'knowledge/index.md',
						backend: 'copilot',
						executionSource: 'extension',
					}],
				}), 'utf8');
				const parsed = await readHarvestIndexForExplorer(storageDirectory);
				assert.equal(parsed?.sessions.length, 1);
				assert.equal(parsed?.sessions[0]?.sessionId, 'session-1');
			});
		});
	});
});
