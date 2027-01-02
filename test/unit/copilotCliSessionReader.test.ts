import * as assert from 'node:assert';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
	createCopilotCliSessionReader,
	deriveCopilotCliSessionStatePath,
	resolveCopilotCliHomePath,
} from '../../src/copilotCliSessionReader';

const fixtureSessionId = '84a4c0f6-321d-401d-907a-72d94089b85e';
const fixtureWorkspacePath = 'E:\\chat-commit';

function getFixtureEventsPath(): string {
	const repositoryRoot = path.resolve(__dirname, '..', '..', '..');
	return path.join(
		repositoryRoot,
		'test',
		'fixtures',
		'copilot-cli',
		'session-state',
		fixtureSessionId,
		'events.jsonl',
	);
}

async function copyFixtureToHome(copilotHomePath: string): Promise<string> {
	const sessionDirectory = path.join(
		deriveCopilotCliSessionStatePath(copilotHomePath),
		fixtureSessionId,
	);
	await fs.mkdir(sessionDirectory, { recursive: true });
	const eventsPath = path.join(sessionDirectory, 'events.jsonl');
	await fs.copyFile(getFixtureEventsPath(), eventsPath);
	return eventsPath;
}

interface TestSession {
	id: string;
	eventLogCwd?: string;
	workspaceYaml?: string;
}

async function writeSession(copilotHomePath: string, session: TestSession): Promise<string> {
	const sessionDirectory = path.join(deriveCopilotCliSessionStatePath(copilotHomePath), session.id);
	await fs.mkdir(sessionDirectory, { recursive: true });
	const events = [
		{
			type: 'session.start',
			timestamp: '2026-12-30T10:00:00.000Z',
			data: {
				sessionId: session.id,
				context: session.eventLogCwd === undefined ? {} : { cwd: session.eventLogCwd },
			},
		},
		{
			type: 'user.message',
			timestamp: '2026-12-30T10:00:01.000Z',
			data: { content: `Message in ${session.id}` },
		},
	];
	const eventsPath = path.join(sessionDirectory, 'events.jsonl');
	await fs.writeFile(eventsPath, events.map((event) => JSON.stringify(event)).join('\n'), 'utf8');
	if (session.workspaceYaml !== undefined) {
		await fs.writeFile(path.join(sessionDirectory, 'workspace.yaml'), session.workspaceYaml, 'utf8');
	}
	return eventsPath;
}

async function readTestSessions(
	sessions: readonly TestSession[],
	workspacePath: string,
	readFile?: (filePath: string) => Promise<string>,
): Promise<{ cwdById: Record<string, string | undefined>; warnings: string[]; eventsPaths: string[] }> {
	const root = await createTemporaryRoot();
	try {
		const eventsPaths: string[] = [];
		for (const session of sessions) {
			eventsPaths.push(await writeSession(root, session));
		}
		const warnings: string[] = [];
		const reader = createCopilotCliSessionReader({
			...(readFile === undefined ? {} : { readFile }),
			getEnvironment: () => ({}),
			getUserHome: () => root,
			logWarning: (message) => {
				warnings.push(message);
			},
		});
		const found = await reader.readCopilotCliSessions({ workspacePath, homePath: root });
		return {
			cwdById: Object.fromEntries(found.map((session) => [session.id, session.cwd])),
			warnings,
			eventsPaths,
		};
	} finally {
		await fs.rm(root, { recursive: true, force: true });
	}
}

async function createTemporaryRoot(): Promise<string> {
	return fs.mkdtemp(path.join(os.tmpdir(), 'session-control-copilot-cli-reader-'));
}

suite('copilotCliSessionReader', () => {
	test('uses an explicit home override before COPILOT_HOME', async () => {
		const root = await createTemporaryRoot();
		const overrideHome = path.join(root, 'configured-copilot-home');
		const environmentHome = path.join(root, 'environment-copilot-home');

		try {
			await copyFixtureToHome(overrideHome);
			const reader = createCopilotCliSessionReader({
				getEnvironment: () => ({ COPILOT_HOME: environmentHome }),
				getUserHome: () => path.join(root, 'user-home'),
				logWarning: () => undefined,
			});

			const sessions = await reader.readCopilotCliSessions({
				workspacePath: fixtureWorkspacePath,
				homePath: overrideHome,
			});

			assert.equal(
				resolveCopilotCliHomePath(overrideHome, { COPILOT_HOME: environmentHome }, path.join(root, 'user-home')),
				overrideHome,
			);
			assert.equal(sessions.length, 1);
			assert.equal(sessions[0]?.sourceFile, path.join(overrideHome, 'session-state', fixtureSessionId, 'events.jsonl'));
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('uses COPILOT_HOME when no home override is configured', async () => {
		const root = await createTemporaryRoot();
		const environmentHome = path.join(root, 'environment-copilot-home');

		try {
			await copyFixtureToHome(environmentHome);
			const reader = createCopilotCliSessionReader({
				getEnvironment: () => ({ COPILOT_HOME: environmentHome }),
				getUserHome: () => path.join(root, 'user-home'),
				logWarning: () => undefined,
			});

			const sessions = await reader.readCopilotCliSessions({
				workspacePath: fixtureWorkspacePath,
			});

			assert.equal(sessions.length, 1);
			assert.equal(sessions[0]?.sourceFile, path.join(environmentHome, 'session-state', fixtureSessionId, 'events.jsonl'));
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('defaults to ~/.copilot when no override or environment value exists', async () => {
		const root = await createTemporaryRoot();
		const userHome = path.join(root, 'user-home');
		const defaultCopilotHome = path.join(userHome, '.copilot');

		try {
			await copyFixtureToHome(defaultCopilotHome);
			const reader = createCopilotCliSessionReader({
				getEnvironment: () => ({}),
				getUserHome: () => userHome,
				logWarning: () => undefined,
			});

			const sessions = await reader.readCopilotCliSessions({
				workspacePath: fixtureWorkspacePath,
			});

			assert.equal(resolveCopilotCliHomePath(undefined, {}, userHome), defaultCopilotHome);
			assert.equal(sessions.length, 1);
			assert.equal(sessions[0]?.sourceFile, path.join(defaultCopilotHome, 'session-state', fixtureSessionId, 'events.jsonl'));
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('returns no sessions when the resolved session-state path is missing', async () => {
		const root = await createTemporaryRoot();

		try {
			const reader = createCopilotCliSessionReader({
				getEnvironment: () => ({}),
				getUserHome: () => root,
				logWarning: () => undefined,
			});

			const sessions = await reader.readCopilotCliSessions({
				workspacePath: fixtureWorkspacePath,
			});

			assert.deepEqual(sessions, []);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('normalizes identity, working directory, turns, timestamps, tools, and a stable revision', async () => {
		const root = await createTemporaryRoot();
		const copilotHome = path.join(root, '.copilot');

		try {
			const eventsPath = await copyFixtureToHome(copilotHome);
			const reader = createCopilotCliSessionReader({
				getEnvironment: () => ({}),
				getUserHome: () => root,
				logWarning: () => undefined,
			});

			const firstRead = await reader.readCopilotCliSessions({
				workspacePath: 'e:\\CHAT-COMMIT',
				homePath: copilotHome,
			});
			const firstSession = firstRead[0];
			assert.ok(firstSession);
			assert.equal(firstSession.provider, 'copilot');
			assert.equal(firstSession.id, fixtureSessionId);
			assert.equal(firstSession.cwd, fixtureWorkspacePath);
			assert.equal(firstSession.title, 'Add Copilot CLI session adapter');
			assert.equal(firstSession.lastMessageDate, '2026-07-29T13:59:37.917Z');
			assert.equal(firstSession.turns.length, 3);

			const requestTurn = firstSession.turns[0];
			assert.equal(requestTurn?.type, 'request');
			if (requestTurn?.type === 'request') {
				assert.equal(requestTurn.prompt, 'Add a GitHub Copilot CLI session adapter.');
				assert.deepEqual(requestTurn.references, ['src/extension.ts']);
				assert.equal(requestTurn.timestamp, '2026-07-29T13:59:25.600Z');
			}

			const toolResponse = firstSession.turns[1];
			assert.equal(toolResponse?.type, 'response');
			if (toolResponse?.type === 'response') {
				assert.equal(toolResponse.content, 'I will inspect the auto-save wiring.');
				assert.equal(toolResponse.timestamp, '2026-07-29T13:59:26.000Z');
				assert.deepEqual(toolResponse.toolCalls, [{
					name: 'grep',
					arguments: '{"query":"session-state","path":"src"}',
					output: 'src/extension.ts: Copilot watcher wiring',
				}]);
			}

			assert.match(firstSession.sourceRevision, /^sha256:[a-f0-9]{64}$/);
			const fixtureContent = await fs.readFile(eventsPath, 'utf8');
			await fs.writeFile(
				eventsPath,
				`${fixtureContent.replace(/\r?\n/g, '\r\n').trimEnd()}\r\n`,
				'utf8',
			);
			const secondRead = await reader.readCopilotCliSessions({
				workspacePath: fixtureWorkspacePath,
				homePath: copilotHome,
			});
			assert.equal(secondRead[0]?.sourceRevision, firstSession.sourceRevision);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('includes only sessions whose working directory matches the project', async () => {
		const root = await createTemporaryRoot();
		const copilotHome = path.join(root, '.copilot');

		try {
			await copyFixtureToHome(copilotHome);
			const reader = createCopilotCliSessionReader({
				getEnvironment: () => ({}),
				getUserHome: () => root,
				logWarning: () => undefined,
			});

			const projectSessions = await reader.readCopilotCliSessions({
				workspacePath: 'E:\\chat-commit\\src',
				homePath: copilotHome,
			});
			const otherProjectSessions = await reader.readCopilotCliSessions({
				workspacePath: 'E:\\another-project',
				homePath: copilotHome,
			});

			assert.equal(projectSessions.length, 1);
			assert.deepEqual(otherProjectSessions, []);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('lists sessions from <repo>.worktrees/<name> under the main repository', async () => {
		const sessions: TestSession[] = [
			{ id: 'win-worktree', eventLogCwd: 'E:\\chat-commit.worktrees\\fix-reader' },
			{ id: 'win-worktree-subfolder', eventLogCwd: 'e:\\CHAT-COMMIT.WORKTREES\\fix-reader\\src' },
			{ id: 'win-similar-name', eventLogCwd: 'E:\\chat-commit-old.worktrees\\fix-reader' },
			{ id: 'win-worktrees-root', eventLogCwd: 'E:\\chat-commit.worktrees' },
			{ id: 'posix-worktree', eventLogCwd: '/home/dev/chat-commit.worktrees/fix-reader' },
			{ id: 'posix-similar-name', eventLogCwd: '/home/dev/chat-commit2.worktrees/fix-reader' },
		];

		const windowsRepository = await readTestSessions(sessions, 'E:\\chat-commit');
		const windowsSimilarRepository = await readTestSessions(sessions, 'E:\\chat-commit-old');
		const windowsOtherRepository = await readTestSessions(sessions, 'E:\\another-project');
		const windowsPrefixRepository = await readTestSessions(sessions, 'E:\\chat');
		const posixRepository = await readTestSessions(sessions, '/home/dev/chat-commit');
		const posixOtherRepository = await readTestSessions(sessions, '/home/dev/chat-commit-old');

		assert.deepEqual(windowsRepository.cwdById, {
			'win-worktree': 'E:\\chat-commit.worktrees\\fix-reader',
			'win-worktree-subfolder': 'e:\\CHAT-COMMIT.WORKTREES\\fix-reader\\src',
		});
		assert.deepEqual(windowsSimilarRepository.cwdById, {
			'win-similar-name': 'E:\\chat-commit-old.worktrees\\fix-reader',
		});
		assert.deepEqual(windowsOtherRepository.cwdById, {});
		assert.deepEqual(windowsPrefixRepository.cwdById, {});
		assert.deepEqual(posixRepository.cwdById, {
			'posix-worktree': '/home/dev/chat-commit.worktrees/fix-reader',
		});
		assert.deepEqual(posixOtherRepository.cwdById, {});
	});

	test('does not list no-folder chats when the home folder is the workspace', async () => {
		const root = await createTemporaryRoot();
		const copilotHome = path.join(root, '.copilot');
		try {
			await writeSession(copilotHome, { id: 'scratch', eventLogCwd: path.join(copilotHome, 'chats', 'abc') });
			await writeSession(copilotHome, {
				id: 'scratch-from-yaml',
				workspaceYaml: `cwd: ${path.join(copilotHome, 'chats', 'def')}\n`,
			});
			await writeSession(copilotHome, { id: 'project', eventLogCwd: path.join(root, 'projects', 'app') });
			await writeSession(copilotHome, { id: 'home', eventLogCwd: root });
			await writeSession(copilotHome, { id: 'similar-name', eventLogCwd: path.join(copilotHome, 'chats-old') });
			const reader = createCopilotCliSessionReader({
				getEnvironment: () => ({}),
				getUserHome: () => root,
				logWarning: () => undefined,
			});

			const found = await reader.readCopilotCliSessions({ workspacePath: root });

			assert.deepEqual(found.map((session) => session.id).sort(), ['home', 'project', 'similar-name']);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('excludes no-folder chats under a custom Copilot home', async () => {
		const root = await createTemporaryRoot();
		const environmentHome = path.join(root, 'environment-copilot');
		const configuredHome = path.join(root, 'configured-copilot');
		try {
			for (const copilotHome of [environmentHome, configuredHome]) {
				await writeSession(copilotHome, { id: 'env-scratch', eventLogCwd: path.join(environmentHome, 'chats', 'a') });
				await writeSession(copilotHome, { id: 'configured-scratch', eventLogCwd: path.join(configuredHome, 'chats', 'b') });
				await writeSession(copilotHome, { id: 'default-chats', eventLogCwd: path.join(root, '.copilot', 'chats', 'c') });
			}
			const reader = createCopilotCliSessionReader({
				getEnvironment: () => ({ COPILOT_HOME: environmentHome }),
				getUserHome: () => root,
				logWarning: () => undefined,
			});

			const fromEnvironment = await reader.readCopilotCliSessions({ workspacePath: root });
			const fromOption = await reader.readCopilotCliSessions({ workspacePath: root, homePath: configuredHome });

			assert.deepEqual(fromEnvironment.map((session) => session.id).sort(), ['configured-scratch', 'default-chats']);
			assert.deepEqual(fromOption.map((session) => session.id).sort(), ['default-chats', 'env-scratch']);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('falls back to the workspace.yaml cwd when the event log has none', async () => {
		const { cwdById, warnings } = await readTestSessions([
			{
				id: 'plain',
				workspaceYaml: 'id: plain\ncwd: E:\\chat-commit\ngit_root: E:\\other\nuser_named: false\n',
			},
			{ id: 'crlf', workspaceYaml: 'id: crlf\r\ncwd: E:\\chat-commit\r\nuser_named: false\r\n' },
			{ id: 'double-quoted', workspaceYaml: 'cwd: "E:\\\\chat-commit\\\\a: b"\n' },
			{ id: 'single-quoted', workspaceYaml: 'cwd: \'E:\\chat-commit\\it\'\'s #1\'\n' },
			{
				id: 'after-multi-line-name',
				workspaceYaml: 'name: |-\n  First line\n  cwd: E:\\wrong\ncwd: E:\\chat-commit\n',
			},
			{ id: 'other-project', workspaceYaml: 'cwd: E:\\another-project\n' },
		], fixtureWorkspacePath);

		assert.deepEqual(cwdById, {
			plain: 'E:\\chat-commit',
			crlf: 'E:\\chat-commit',
			'double-quoted': 'E:\\chat-commit\\a: b',
			'single-quoted': 'E:\\chat-commit\\it\'s #1',
			'after-multi-line-name': 'E:\\chat-commit',
		});
		assert.deepEqual(warnings, []);
	});

	test('keeps the event log cwd when workspace.yaml has a different one', async () => {
		const sessions: TestSession[] = [{
			id: 'both',
			eventLogCwd: 'E:\\chat-commit',
			workspaceYaml: 'cwd: E:\\another-project\n',
		}];

		const eventLogWorkspace = await readTestSessions(sessions, 'E:\\chat-commit');
		const yamlWorkspace = await readTestSessions(sessions, 'E:\\another-project');

		assert.deepEqual(eventLogWorkspace.cwdById, { both: 'E:\\chat-commit' });
		assert.deepEqual(yamlWorkspace.cwdById, {});
	});

	test('keeps reading and logs a skip when workspace.yaml is missing, malformed, or unreadable', async () => {
		const { cwdById, warnings, eventsPaths } = await readTestSessions([
			{ id: 'a-missing' },
			{ id: 'b-empty', workspaceYaml: '' },
			{ id: 'c-no-cwd', workspaceYaml: 'id: c-no-cwd\ncwd:\nuser_named: false\n' },
			{ id: 'd-null', workspaceYaml: 'cwd: null\n' },
			{ id: 'e-open-quote', workspaceYaml: 'cwd: "E:\\\\chat-commit\n' },
			{ id: 'f-bad-escape', workspaceYaml: 'cwd: "E:\\chat-commit"\n' },
			{ id: 'g-not-yaml', workspaceYaml: '{{{ \u0000 not yaml' },
			{ id: 'h-unreadable', workspaceYaml: 'cwd: E:\\chat-commit\n' },
			{ id: 'z-valid', eventLogCwd: 'E:\\chat-commit' },
		], fixtureWorkspacePath, async (filePath) => {
			if (filePath.endsWith(path.join('h-unreadable', 'workspace.yaml'))) {
				throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
			}
			return fs.readFile(filePath, 'utf8');
		});

		assert.deepEqual(cwdById, { 'z-valid': 'E:\\chat-commit' });
		const unreadablePath = path.join(path.dirname(eventsPaths[7] ?? ''), 'workspace.yaml');
		assert.deepEqual([...warnings].sort(), [
			`Could not read Copilot CLI workspace file: ${unreadablePath}`,
			...eventsPaths.slice(0, 8).map((eventsPath) =>
				`Skipped Copilot CLI session with no folder in its event log or workspace.yaml: ${eventsPath}`),
		]);
	});

	test('reads only session-state event logs and never reads provider database or settings state', async () => {
		const fixtureContent = await fs.readFile(getFixtureEventsPath(), 'utf8');
		const readPaths: string[] = [];
		const listedPaths: string[] = [];
		const copilotHome = path.join('C:', 'sanitized-user', '.copilot');
		const reader = createCopilotCliSessionReader({
			listSessionDirectories: async (directoryPath) => {
				listedPaths.push(directoryPath);
				return [fixtureSessionId];
			},
			readFile: async (filePath) => {
				readPaths.push(filePath);
				return fixtureContent;
			},
			getEnvironment: () => ({}),
			getUserHome: () => path.join('C:', 'sanitized-user'),
			logWarning: () => undefined,
		});

		const sessions = await reader.readCopilotCliSessions({
			workspacePath: fixtureWorkspacePath,
			homePath: copilotHome,
		});

		assert.equal(sessions.length, 1);
		assert.deepEqual(listedPaths, [path.join(copilotHome, 'session-state')]);
		assert.deepEqual(readPaths, [
			path.join(copilotHome, 'session-state', fixtureSessionId, 'events.jsonl'),
		]);
		assert.equal(
			[...listedPaths, ...readPaths].some((filePath) =>
				/session-store\.db|settings\.json|config\.json/i.test(filePath)),
			false,
		);
	});
});
