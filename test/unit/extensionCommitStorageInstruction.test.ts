import * as assert from 'node:assert';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import {
	COMMIT_STORAGE_INSTRUCTION_END,
	COMMIT_STORAGE_INSTRUCTION_START,
	installCommitStorageInstruction,
	upsertCommitStorageInstructionBlock,
} from '../../src/extension';

async function createWorkspace(files: Record<string, string>): Promise<string> {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), 'session-control-commit-storage-'));
	for (const [relativePath, content] of Object.entries(files)) {
		const filePath = path.join(root, relativePath);
		await fs.mkdir(path.dirname(filePath), { recursive: true });
		await fs.writeFile(filePath, content, 'utf8');
	}
	return root;
}

function countOccurrences(content: string, needle: string): number {
	return content.split(needle).length - 1;
}

async function install(root: string, storagePath = '.chat', logs: string[] = []) {
	return installCommitStorageInstruction({
		workspaceRoot: root,
		storagePath,
		log: (message) => logs.push(message),
	});
}

suite('extension commit-storage instruction', () => {
	test('adds one managed block to existing AGENTS.md and copilot-instructions.md when not ignored', async () => {
		const root = await createWorkspace({
			'.gitignore': 'node_modules/\n',
			'AGENTS.md': '# Agents\n',
			'.github/copilot-instructions.md': '# Copilot\n',
		});
		try {
			const result = await install(root);
			assert.equal(result.status, 'completed');
			assert.equal(result.updatedFiles.length, 2);
			for (const relativePath of ['AGENTS.md', '.github/copilot-instructions.md']) {
				const content = await fs.readFile(path.join(root, relativePath), 'utf8');
				assert.equal(countOccurrences(content, COMMIT_STORAGE_INSTRUCTION_START), 1, relativePath);
				assert.equal(countOccurrences(content, COMMIT_STORAGE_INSTRUCTION_END), 1, relativePath);
				assert.match(content, /`\.chat\/`/);
				assert.match(content, /same commit as the related code changes/);
				assert.match(content, /Unless the user explicitly instructs otherwise for that commit/);
			}
			assert.equal(await fs.readFile(path.join(root, '.gitignore'), 'utf8'), 'node_modules/\n');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	for (const [choice, files] of [
		['agents', ['AGENTS.md']],
		['copilot', ['.github/copilot-instructions.md']],
		['both', ['AGENTS.md', '.github/copilot-instructions.md']],
	] as const) {
		test(`prompts for missing targets and installs managed guidance for ${choice}`, async () => {
			const root = await createWorkspace({ '.gitignore': 'node_modules/\n' });
			let prompts = 0;
			try {
				const result = await installCommitStorageInstruction({
					workspaceRoot: root, storagePath: 'sessions', log: () => undefined,
					chooseMissingTargets: async () => {
						prompts++;
						return choice;
					},
				});
				assert.equal(result.status, 'completed');
				assert.equal(prompts, 1);
				assert.deepEqual(result.updatedFiles, files.map((file) => path.join(root, file)));
				const expected = upsertCommitStorageInstructionBlock('', 'sessions').content;
				for (const file of ['AGENTS.md', '.github/copilot-instructions.md']) {
					const target = path.join(root, file);
					if (result.updatedFiles.includes(target)) {
						assert.equal(await fs.readFile(target, 'utf8'), expected);
					} else {
						await assert.rejects(fs.access(target), { code: 'ENOENT' });
					}
				}
			} finally {
				await fs.rm(root, { recursive: true, force: true });
			}
		});
	}

	test('preserves a file created by another writer while the prompt is open', async () => {
		const root = await createWorkspace({ '.gitignore': 'node_modules/\n' });
		const agentsFile = path.join(root, 'AGENTS.md');
		try {
			const result = await installCommitStorageInstruction({
				workspaceRoot: root, storagePath: 'sessions', log: () => undefined,
				chooseMissingTargets: async () => {
					await fs.writeFile(agentsFile, '# Other instructions\n', 'utf8');
					return 'agents';
				},
			});
			assert.deepEqual(result.updatedFiles, []);
			assert.equal(await fs.readFile(agentsFile, 'utf8'), '# Other instructions\n');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('decline creates no files and suppresses later prompts', async () => {
		const root = await createWorkspace({ '.gitignore': 'node_modules/\n' });
		let prompts = 0;
		let suppressed = false;
		try {
			const deps = { workspaceRoot: root, storagePath: '.chat', log: () => undefined,
				chooseMissingTargets: async () => { prompts++; return undefined; },
				isMissingTargetsPromptSuppressed: () => suppressed,
				suppressMissingTargetsPrompt: () => { suppressed = true; } };
			await installCommitStorageInstruction(deps);
			await installCommitStorageInstruction(deps);
			assert.equal(prompts, 1);
			await assert.rejects(fs.access(path.join(root, 'AGENTS.md')));
			await assert.rejects(fs.access(path.join(root, '.github', 'copilot-instructions.md')));
			await fs.writeFile(path.join(root, 'AGENTS.md'), '# Agents\n', 'utf8');
			const updated = await installCommitStorageInstruction(deps);
			assert.deepEqual(updated.updatedFiles, [path.join(root, 'AGENTS.md')]);
			assert.equal(prompts, 1);
		} finally { await fs.rm(root, { recursive: true, force: true }); }
	});

	test('does not prompt when an instruction target already exists', async () => {
		const root = await createWorkspace({ 'AGENTS.md': '# Agents\n' });
		let prompts = 0;
		try {
			await installCommitStorageInstruction({ workspaceRoot: root, storagePath: '.chat', log: () => undefined,
				chooseMissingTargets: async () => { prompts++; return 'both'; } });
			assert.equal(prompts, 0);
			assert.match(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), /commit saved sessions/);
		} finally { await fs.rm(root, { recursive: true, force: true }); }
	});

	test('does not prompt when installation is opted out or storage is ignored', async () => {
		const root = await createWorkspace({ '.gitignore': '.chat/\n' });
		let prompts = 0;
		try {
			const chooseMissingTargets = async () => { prompts++; return 'both' as const; };
			const ignored = await installCommitStorageInstruction({ workspaceRoot: root, storagePath: '.chat', log: () => undefined, chooseMissingTargets });
			const optedOut = await installCommitStorageInstruction({ workspaceRoot: root, storagePath: 'sessions', includeInGitignore: true, log: () => undefined, chooseMissingTargets });
			assert.equal(ignored.status, 'ignored');
			assert.equal(optedOut.status, 'opted-out');
			assert.equal(prompts, 0);
			await assert.rejects(fs.access(path.join(root, 'AGENTS.md')));
		} finally { await fs.rm(root, { recursive: true, force: true }); }
	});

	for (const entry of ['.chat', '.chat/', './.chat/', '/.chat/']) {
		test(`does not modify files when .gitignore contains equivalent entry ${entry}`, async () => {
			const root = await createWorkspace({
				'.gitignore': `${entry}\n`,
				'AGENTS.md': '# Agents\n',
				'.github/copilot-instructions.md': '# Copilot\n',
			});
			try {
				const result = await install(root);
				assert.equal(result.status, 'ignored');
				assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), '# Agents\n');
				assert.equal(
					await fs.readFile(path.join(root, '.github', 'copilot-instructions.md'), 'utf8'),
					'# Copilot\n',
				);
			} finally {
				await fs.rm(root, { recursive: true, force: true });
			}
		});
	}

	test('does not modify files when includeInGitignore is true', async () => {
		const root = await createWorkspace({
			'AGENTS.md': '# Agents\n',
			'.github/copilot-instructions.md': '# Copilot\n',
		});
		try {
			const result = await installCommitStorageInstruction({
				workspaceRoot: root,
				storagePath: '.chat',
				includeInGitignore: true,
				log: () => undefined,
			});
			assert.equal(result.status, 'opted-out');
			assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), '# Agents\n');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('installs when there is no .gitignore at all', async () => {
		const root = await createWorkspace({ 'AGENTS.md': '# Agents\n' });
		try {
			const result = await install(root);
			assert.equal(result.status, 'completed');
			assert.match(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), /commit saved sessions/);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('uses a custom storagePath for the gitignore check and the instruction', async () => {
		const root = await createWorkspace({
			'.gitignore': '.chat/\n',
			'AGENTS.md': '# Agents\n',
		});
		try {
			const result = await install(root, 'sessions');
			assert.equal(result.status, 'completed');
			const content = await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8');
			assert.match(content, /`sessions\/`/);
			assert.doesNotMatch(content, /\.chat/);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('does not install for a custom storagePath that is ignored', async () => {
		const root = await createWorkspace({
			'.gitignore': 'sessions/\n',
			'AGENTS.md': '# Agents\n',
		});
		try {
			const result = await install(root, 'sessions');
			assert.equal(result.status, 'ignored');
			assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), '# Agents\n');
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('is idempotent: a second run leaves both files byte-identical with one block each', async () => {
		const root = await createWorkspace({
			'AGENTS.md': '# Agents\n',
			'.github/copilot-instructions.md': '# Copilot\n',
		});
		try {
			await install(root);
			const agentsAfterFirst = await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8');
			const copilotAfterFirst = await fs.readFile(
				path.join(root, '.github', 'copilot-instructions.md'),
				'utf8',
			);
			const second = await install(root);
			assert.deepEqual(second.updatedFiles, []);
			assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), agentsAfterFirst);
			assert.equal(
				await fs.readFile(path.join(root, '.github', 'copilot-instructions.md'), 'utf8'),
				copilotAfterFirst,
			);
			assert.equal(countOccurrences(agentsAfterFirst, COMMIT_STORAGE_INSTRUCTION_START), 1);
			assert.equal(countOccurrences(copilotAfterFirst, COMMIT_STORAGE_INSTRUCTION_START), 1);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('replaces an outdated managed block in place preserving surrounding content', async () => {
		const outdated = [
			'# Agents',
			'before',
			COMMIT_STORAGE_INSTRUCTION_START,
			'old instruction mentioning .chat',
			COMMIT_STORAGE_INSTRUCTION_END,
			'after',
			'',
		].join('\n');
		const root = await createWorkspace({ 'AGENTS.md': outdated });
		try {
			await install(root);
			const content = await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8');
			assert.ok(content.startsWith('# Agents\nbefore\n'));
			assert.ok(content.endsWith('\nafter\n'));
			assert.doesNotMatch(content, /old instruction/);
			assert.match(content, /same commit as the related code changes/);
			assert.equal(countOccurrences(content, COMMIT_STORAGE_INSTRUCTION_START), 1);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('leaves a pre-existing block untouched after the folder becomes ignored', async () => {
		const root = await createWorkspace({
			'.gitignore': 'node_modules/\n',
			'AGENTS.md': '# Agents\n',
		});
		try {
			await install(root);
			const installed = await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8');
			await fs.writeFile(path.join(root, '.gitignore'), 'node_modules/\n.chat/\n', 'utf8');
			const result = await install(root);
			assert.equal(result.status, 'ignored');
			assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), installed);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});

	test('is a no-op with no workspace folder', async () => {
		const result = await installCommitStorageInstruction({
			workspaceRoot: undefined,
			storagePath: '.chat',
			log: () => undefined,
			chooseMissingTargets: async () => assert.fail('Unexpected prompt'),
		});
		assert.equal(result.status, 'no-workspace');
		assert.deepEqual(result.updatedFiles, []);
	});

	test('a write failure for one target does not prevent updating the other or throw', async () => {
		const root = await createWorkspace({
			'AGENTS.md': '# Agents\n',
			'.github/copilot-instructions.md': '# Copilot\n',
		});
		const logs: string[] = [];
		try {
			const result = await installCommitStorageInstruction({
				workspaceRoot: root,
				storagePath: '.chat',
				log: (message) => logs.push(message),
				writeFile: async (filePath, content) => {
					if (filePath.endsWith('AGENTS.md')) {
						throw new Error('simulated write failure');
					}
					await fs.writeFile(filePath, content, 'utf8');
				},
			});
			assert.equal(result.status, 'completed');
			assert.equal(result.updatedFiles.length, 1);
			assert.match(result.updatedFiles[0] ?? '', /copilot-instructions\.md$/);
			assert.match(
				await fs.readFile(path.join(root, '.github', 'copilot-instructions.md'), 'utf8'),
				/commit saved sessions/,
			);
			assert.equal(await fs.readFile(path.join(root, 'AGENTS.md'), 'utf8'), '# Agents\n');
			assert.ok(logs.some((message) => message.includes('AGENTS.md')));
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
