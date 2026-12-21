import * as assert from 'node:assert';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
	PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND,
	isPrepareOnCaptureEnabled,
	requestKnowledgePreparationAfterCapture,
} from '../../src/knowledgeMaintenanceCapture';

interface SettingContribution {
	type?: string;
	default?: unknown;
	scope?: string;
}

interface PackageManifest {
	contributes: {
		commands: { command: string; title: string }[];
		configuration: {
			properties: Record<string, SettingContribution>;
		};
		menus: {
			commandPalette?: { command: string }[];
			'view/title'?: { command: string; when?: string; group?: string }[];
		};
	};
}

async function readPackageManifest(): Promise<PackageManifest> {
	const raw = await fs.readFile(path.join(__dirname, '..', '..', '..', 'package.json'), 'utf8');
	return JSON.parse(raw) as PackageManifest;
}

function createWorkspaceFolder(): vscode.WorkspaceFolder {
	return {
		uri: vscode.Uri.file(path.resolve('E:/alpha')),
		name: 'alpha',
		index: 0,
	} as vscode.WorkspaceFolder;
}

suite('knowledge maintenance capture', () => {
	test('public configuration exposes the harvest settings the Pro package already reads', async () => {
		const manifest = await readPackageManifest();
		const properties = manifest.contributes.configuration.properties;

		assert.equal(properties['session-control.knowledge.bundlePath']?.default, './knowledge');
		assert.equal(properties['session-control.knowledge.minConfidence']?.default, 0.6);
		assert.equal(properties['session-control.knowledge.prepareOnCapture']?.default, false);
		assert.deepEqual(properties['session-control.knowledge.excludePaths']?.default, []);
		assert.deepEqual(properties['session-control.knowledge.companyPolicyPaths']?.default, [
			'CLAUDE.md',
			'AGENTS.md',
			'plans',
		]);
		assert.equal(properties['session-control.knowledge.bundlePath']?.scope, 'resource');
	});

	test('Prepare Knowledge Maintenance is a public command gated on the loaded Pro package', async () => {
		const manifest = await readPackageManifest();
		const command = manifest.contributes.commands.find(
			(contribution) => contribution.command === PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND,
		);
		assert.equal(command?.title, 'Prepare Knowledge Maintenance');

		const palette = (manifest.contributes.menus.commandPalette ?? []).filter(
			(contribution) => contribution.command === PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND,
		);
		assert.equal(palette.length, 1);

		const titleActions = (manifest.contributes.menus['view/title'] ?? []).filter(
			(contribution) => contribution.command === PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND,
		);
		assert.equal(titleActions.length, 1);
		assert.equal(titleActions[0]?.when, 'view == session-control.sessionExplorer && session-control.proFeaturesLoaded');
	});

	test('prepare-on-capture stays off unless the public setting is enabled', async () => {
		const workspaceFolder = createWorkspaceFolder();
		const executed: unknown[] = [];
		const disabled = {
			get: <T>(key: string, defaultValue?: T) =>
				(key === 'knowledge.prepareOnCapture' ? false : defaultValue) as T,
		} as vscode.WorkspaceConfiguration;
		const enabled = {
			get: <T>(key: string, defaultValue?: T) =>
				(key === 'knowledge.prepareOnCapture' ? true : defaultValue) as T,
		} as vscode.WorkspaceConfiguration;

		assert.equal(isPrepareOnCaptureEnabled(disabled), false);
		assert.equal(
			await requestKnowledgePreparationAfterCapture(workspaceFolder, ['session-1.json'], {
				getConfiguration: () => disabled,
				getCommands: async () => [PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND],
				executeCommand: async (_command, input) => {
					executed.push(input);
				},
				log: () => undefined,
			}),
			false,
		);
		assert.equal(executed.length, 0);

		assert.equal(
			await requestKnowledgePreparationAfterCapture(workspaceFolder, ['session-1.json'], {
				getConfiguration: () => enabled,
				getCommands: async () => [PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND],
				executeCommand: async (command, input) => {
					executed.push({ command, input });
				},
				log: () => undefined,
			}),
			true,
		);
		assert.equal(executed.length, 1);
	});

	test('missing Pro command does not fail capture preparation', async () => {
		const workspaceFolder = createWorkspaceFolder();
		const enabled = {
			get: <T>(key: string, defaultValue?: T) =>
				(key === 'knowledge.prepareOnCapture' ? true : defaultValue) as T,
		} as vscode.WorkspaceConfiguration;

		assert.equal(
			await requestKnowledgePreparationAfterCapture(workspaceFolder, ['session-1.json'], {
				getConfiguration: () => enabled,
				getCommands: async () => [],
				executeCommand: async () => {
					throw new Error('must not execute a missing Pro command');
				},
				log: () => undefined,
			}),
			false,
		);
	});
});
