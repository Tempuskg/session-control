import * as vscode from 'vscode';

export const PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND =
	'session-control-pro.prepareKnowledgeMaintenance';

export interface KnowledgeMaintenanceCaptureDeps {
	getConfiguration: (workspaceFolder: vscode.WorkspaceFolder) => vscode.WorkspaceConfiguration;
	getCommands: () => Thenable<readonly string[]>;
	executeCommand: (command: string, input: unknown) => Thenable<unknown>;
	log: (message: string) => void;
}

export function isPrepareOnCaptureEnabled(
	configuration: vscode.WorkspaceConfiguration,
): boolean {
	return configuration.get<boolean>('knowledge.prepareOnCapture', false) === true;
}

export async function requestKnowledgePreparationAfterCapture(
	workspaceFolder: vscode.WorkspaceFolder,
	fileNames: readonly string[],
	deps: KnowledgeMaintenanceCaptureDeps,
): Promise<boolean> {
	if (fileNames.length === 0 || !isPrepareOnCaptureEnabled(deps.getConfiguration(workspaceFolder))) {
		return false;
	}

	const commands = await deps.getCommands();
	if (!commands.includes(PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND)) {
		return false;
	}

	try {
		await deps.executeCommand(PREPARE_KNOWLEDGE_MAINTENANCE_COMMAND, {
			workspaceFolder,
			fileNames,
		});
		return true;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		deps.log(`Knowledge maintenance preparation after capture failed: ${message}`);
		return false;
	}
}

export function createDefaultKnowledgeMaintenanceCaptureDeps(
	log: (message: string) => void,
): KnowledgeMaintenanceCaptureDeps {
	return {
		getConfiguration: (workspaceFolder) =>
			vscode.workspace.getConfiguration('session-control', workspaceFolder.uri),
		getCommands: () => vscode.commands.getCommands(true),
		executeCommand: (command, input) => vscode.commands.executeCommand(command, input),
		log,
	};
}
