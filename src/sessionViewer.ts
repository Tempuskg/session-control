import * as path from 'node:path';
import * as vscode from 'vscode';
import { marked } from 'marked';
import { ChatSession, RequestTurn, ResponseTurn, SavedTurn, ToolCall } from './types';

function getNonce(): string {
	const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	let nonce = '';
	for (let i = 0; i < 32; i++) {
		nonce += chars.charAt(Math.floor(Math.random() * chars.length));
	}
	return nonce;
}

export function escapeHtml(str: string): string {
	return str
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#039;');
}

function formatDate(isoDate: string): string {
	const ts = Date.parse(isoDate);
	if (!Number.isFinite(ts)) {
		return isoDate;
	}
	return new Date(ts).toLocaleString();
}

function renderToolCallHtml(toolCall: ToolCall): string {
	const name = escapeHtml(toolCall.name);
	const summaryText = toolCall.summary ? ` — <span class="tool-summary-text">${escapeHtml(toolCall.summary)}</span>` : '';
	const argsSection = toolCall.arguments
		? `<div class="tool-section"><span class="tool-label">Arguments</span><pre><code>${escapeHtml(toolCall.arguments)}</code></pre></div>`
		: '';
	const outputSection = toolCall.output
		? `<div class="tool-section"><span class="tool-label">Output</span><pre><code>${escapeHtml(toolCall.output)}</code></pre></div>`
		: '';

	return `<details class="tool-call">
			<summary class="tool-call-summary"><span class="tool-name">${name}</span>${summaryText}</summary>
			${argsSection}${outputSection}
		</details>`;
}

/** Compact single-line preview for a collapsed prompt in Prompts view. */
function buildPromptPreview(prompt: string, maxLength = 120): string {
	const plain = prompt.replace(/\s+/g, ' ').trim();
	if (plain.length <= maxLength) {
		return plain;
	}
	return `${plain.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function renderRequestTurnHtml(turn: RequestTurn, index: number): string {
	const timestamp = escapeHtml(formatDate(turn.timestamp));
	const contentHtml = marked.parse(turn.prompt) as string;
	const refsHtml = turn.references.length > 0
		? `<div class="references">${turn.references.map((r) => `<span class="ref-chip">${escapeHtml(r)}</span>`).join('')}</div>`
		: '';
	const bodyId = `promptBody${index}`;
	const preview = escapeHtml(buildPromptPreview(turn.prompt));

	return `<div class="turn turn-request" data-index="${index}">
		<div class="turn-header">
			<span class="turn-icon">👤</span>
			<span class="turn-participant">${escapeHtml(turn.participant)}</span>
			<span class="turn-timestamp">${timestamp}</span>
		</div>
		<div class="prompt-preview">${preview}</div>
		<div class="prompt-body" id="${bodyId}">
			<div class="turn-content">${contentHtml}</div>
			${refsHtml}
		</div>
	</div>`;
}

function renderResponseTurnHtml(turn: ResponseTurn, index: number): string {
	const timestamp = escapeHtml(formatDate(turn.timestamp));
	const contentHtml = marked.parse(turn.content) as string;
	const toolCallsHtml = turn.toolCalls.length > 0
		? `<div class="tool-calls">${turn.toolCalls.map((tc) => renderToolCallHtml(tc)).join('')}</div>`
		: '';

	return `<div class="turn turn-response" data-index="${index}">
		<div class="turn-header">
			<span class="turn-icon">🤖</span>
			<span class="turn-participant">${escapeHtml(turn.participant)}</span>
			<span class="turn-timestamp">${timestamp}</span>
		</div>
		<div class="turn-content">${contentHtml}</div>
		${toolCallsHtml}
	</div>`;
}

export function renderTurnHtml(turn: SavedTurn, index: number): string {
	if (turn.type === 'request') {
		return renderRequestTurnHtml(turn, index);
	}
	return renderResponseTurnHtml(turn, index);
}

export interface PromptGroup {
	/** Index of the request turn that opens the group, or null for replies that precede the first prompt. */
	requestIndex: number | null;
	/** Indices of the response turns that follow the request, up to the next request. */
	responseIndices: number[];
}

/**
 * Groups turns by the prompt they follow. A leading run of responses (e.g. part 2 of a
 * multi-part session) forms its own group with a null requestIndex.
 */
export function groupTurnsByPrompt(turns: readonly SavedTurn[]): PromptGroup[] {
	const groups: PromptGroup[] = [];
	let current: PromptGroup | undefined;
	turns.forEach((turn, index) => {
		if (turn.type === 'request') {
			current = { requestIndex: index, responseIndices: [] };
			groups.push(current);
			return;
		}
		if (!current) {
			current = { requestIndex: null, responseIndices: [] };
			groups.push(current);
		}
		current.responseIndices.push(index);
	});
	return groups;
}

function renderConversationHtml(turns: readonly SavedTurn[]): string {
	const parts: string[] = [];
	groupTurnsByPrompt(turns).forEach((group, groupIndex) => {
		if (group.requestIndex !== null) {
			const request = turns[group.requestIndex];
			if (request) {
				parts.push(renderTurnHtml(request, group.requestIndex));
			}
		}
		const count = group.responseIndices.length;
		if (count === 0) {
			return;
		}
		const groupId = `replyGroup${groupIndex}`;
		const label = `Show ${count} ${count === 1 ? 'response' : 'responses'}`;
		const replies = group.responseIndices
			.map((i) => {
				const turn = turns[i];
				return turn ? renderTurnHtml(turn, i) : '';
			})
			.join('\n');
		parts.push(`<div class="reply-toggle-row"><button type="button" class="reply-toggle" data-count="${count}" aria-expanded="false" aria-controls="${groupId}">${label}</button></div>
<div class="reply-group" id="${groupId}">${replies}</div>`);
	});
	return parts.join('\n');
}

export function buildPageHtml(
	session: ChatSession,
	cssUri: string,
	cspSource: string,
	nonce: string,
	filePath: string,
): string {
	const summaryHtml = session.markdownSummary
		? (marked.parse(session.markdownSummary) as string)
		: '<p class="empty-state"><em>No summary available.</em></p>';

	const turnsHtml = session.turns.length > 0
		? renderConversationHtml(session.turns)
		: '<p class="empty-state"><em>No turns recorded.</em></p>';

	const gitHtml = session.git
		? `<span class="meta-item meta-git">${escapeHtml(session.git.branch)} @ <code>${escapeHtml(session.git.commit.slice(0, 7))}</code>${session.git.dirty ? ' <span class="dirty-badge">dirty</span>' : ''}</span>`
		: '';

	const multiPartHtml = session.totalParts !== null && session.totalParts > 1
		? `<div class="part-indicator">Part ${session.part ?? '?'} of ${session.totalParts}</div>`
		: '';

	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<link href="${cssUri}" rel="stylesheet">
	<title>${escapeHtml(session.title)}</title>
</head>
<body>
	<div class="session-header">
		<div class="header-title-row">
			<h1 class="session-title">${escapeHtml(session.title)}</h1>
			<div class="header-actions">
				<button type="button" class="open-json-btn prompts-view-btn" id="promptsViewToggle" aria-pressed="false"${session.turns.length === 0 ? ' disabled' : ''}>Prompts view</button>
				<button class="open-json-btn" id="openRawJson">Open Raw JSON</button>
			</div>
		</div>
		<div class="header-meta">
			<span class="meta-item">${escapeHtml(formatDate(session.savedAt))}</span>
			<span class="meta-item">${session.totalTurns} turns</span>
			${gitHtml}
			<span class="meta-item meta-vscode">VS Code ${escapeHtml(session.vscodeVersion)}</span>
		</div>
	</div>
	<details class="search-panel" open>
		<summary class="search-panel-header">Search</summary>
		<div class="search-toolbar" role="search" aria-label="Search session content">
			<input id="searchInput" class="search-input" type="search" placeholder="Search summary and conversation..." aria-label="Search summary and conversation" />
			<div class="search-actions">
				<button id="searchPrev" class="search-btn" type="button" aria-label="Previous match">Prev</button>
				<button id="searchNext" class="search-btn" type="button" aria-label="Next match">Next</button>
				<button id="searchClear" class="search-btn search-btn-clear" type="button" aria-label="Clear search">Clear</button>
			</div>
			<span id="searchStatus" class="search-status" aria-live="polite">No search term</span>
		</div>
	</details>
	${multiPartHtml}
	<details class="section" open>
		<summary class="section-header">Summary</summary>
		<div class="section-body" id="summaryBody">${summaryHtml}</div>
	</details>
	<details class="section">
		<summary class="section-header">Full Conversation (${session.totalTurns} turns)</summary>
		<div class="section-body conversation" id="conversation">${turnsHtml}</div>
	</details>
	<div class="session-footer">
		<span class="footer-path">${escapeHtml(filePath)}</span>
		<span class="footer-id">ID: ${escapeHtml(session.id)}</span>
	</div>
	<script nonce="${nonce}">
		const vscode = acquireVsCodeApi();
		document.getElementById('openRawJson').addEventListener('click', function () {
			vscode.postMessage({ command: 'openRawJson' });
		});

		const searchInput = document.getElementById('searchInput');
		const searchPrev = document.getElementById('searchPrev');
		const searchNext = document.getElementById('searchNext');
		const searchClear = document.getElementById('searchClear');
		const searchStatus = document.getElementById('searchStatus');
		const searchRoots = Array.from(document.querySelectorAll('.section-body'));
		const highlightedClass = 'search-highlight';
		const activeClass = 'search-highlight-active';
		let matches = [];
		let activeMatchIndex = -1;

		function pluralize(count, singular, plural) {
			return count === 1 ? singular : plural;
		}

		function updateSearchStatus() {
			if (!searchInput.value.trim()) {
				searchStatus.textContent = 'No search term';
				return;
			}
			if (matches.length === 0) {
				searchStatus.textContent = 'No matches';
				return;
			}
			searchStatus.textContent = matches.length + ' ' + pluralize(matches.length, 'match', 'matches') + ' (' + (activeMatchIndex + 1) + '/' + matches.length + ')';
		}

		function updateSearchButtons() {
			const noMatches = matches.length === 0;
			searchPrev.disabled = noMatches;
			searchNext.disabled = noMatches;
		}

		function clearHighlights() {
			const highlightedNodes = document.querySelectorAll('mark.' + highlightedClass);
			for (const node of highlightedNodes) {
				const parent = node.parentNode;
				if (!parent) {
					continue;
				}
				parent.replaceChild(document.createTextNode(node.textContent || ''), node);
				parent.normalize();
			}
			matches = [];
			activeMatchIndex = -1;
		}

		function openAncestorDetails(node) {
			let current = node.parentElement;
			while (current) {
				if (current.tagName === 'DETAILS') {
					current.open = true;
				}
				if (current.classList.contains('reply-group')) {
					setReplyGroupExpanded(current, true);
				}
				if (current.classList.contains('turn-request') && current.classList.contains('collapsed')) {
					setPromptCollapsed(current, false);
				}
				current = current.parentElement;
			}
		}

		function setActiveMatch(index) {
			if (matches.length === 0) {
				activeMatchIndex = -1;
				updateSearchStatus();
				return;
			}

			for (const match of matches) {
				match.classList.remove(activeClass);
			}

			activeMatchIndex = ((index % matches.length) + matches.length) % matches.length;
			const activeMatch = matches[activeMatchIndex];
			activeMatch.classList.add(activeClass);
			openAncestorDetails(activeMatch);
			activeMatch.scrollIntoView({ behavior: 'smooth', block: 'center' });
			updateSearchStatus();
		}

		function highlightMatches(term) {
			if (!term) {
				return;
			}
			const normalizedTerm = term.toLowerCase();
			for (const root of searchRoots) {
				const textNodes = [];
				const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
					acceptNode: function (node) {
						if (!node.nodeValue || !node.nodeValue.trim()) {
							return NodeFilter.FILTER_REJECT;
						}
						const parentElement = node.parentElement;
						if (!parentElement) {
							return NodeFilter.FILTER_REJECT;
						}
						const tagName = parentElement.tagName;
						if (tagName === 'SCRIPT' || tagName === 'STYLE' || tagName === 'MARK') {
							return NodeFilter.FILTER_REJECT;
						}
						if (parentElement.closest('.prompt-preview') || parentElement.closest('.prompt-collapse-toggle')) {
							return NodeFilter.FILTER_REJECT;
						}
						if (node.nodeValue.toLowerCase().indexOf(normalizedTerm) === -1) {
							return NodeFilter.FILTER_REJECT;
						}
						return NodeFilter.FILTER_ACCEPT;
					},
				});

				let currentNode = walker.nextNode();
				while (currentNode) {
					textNodes.push(currentNode);
					currentNode = walker.nextNode();
				}

				for (const textNode of textNodes) {
					const text = textNode.nodeValue || '';
					const lowerText = text.toLowerCase();
					let fromIndex = 0;
					let matchIndex = lowerText.indexOf(normalizedTerm, fromIndex);
					if (matchIndex === -1) {
						continue;
					}

					const fragment = document.createDocumentFragment();
					while (matchIndex !== -1) {
						if (matchIndex > fromIndex) {
							fragment.appendChild(document.createTextNode(text.slice(fromIndex, matchIndex)));
						}
						const matchedText = text.slice(matchIndex, matchIndex + term.length);
						const mark = document.createElement('mark');
						mark.className = highlightedClass;
						mark.textContent = matchedText;
						fragment.appendChild(mark);
						matches.push(mark);
						fromIndex = matchIndex + term.length;
						matchIndex = lowerText.indexOf(normalizedTerm, fromIndex);
					}
					if (fromIndex < text.length) {
						fragment.appendChild(document.createTextNode(text.slice(fromIndex)));
					}
					textNode.parentNode.replaceChild(fragment, textNode);
				}
			}
		}

		function runSearch() {
			const term = searchInput.value.trim();
			clearHighlights();
			highlightMatches(term);
			updateSearchButtons();
			if (matches.length > 0) {
				setActiveMatch(0);
				return;
			}
			updateSearchStatus();
		}

		searchInput.addEventListener('input', runSearch);
		searchInput.addEventListener('keydown', function (event) {
			if (event.key === 'Enter') {
				event.preventDefault();
				setActiveMatch(activeMatchIndex + (event.shiftKey ? -1 : 1));
			}
		});

		searchPrev.addEventListener('click', function () {
			setActiveMatch(activeMatchIndex - 1);
		});

		searchNext.addEventListener('click', function () {
			setActiveMatch(activeMatchIndex + 1);
		});

		searchClear.addEventListener('click', function () {
			searchInput.value = '';
			runSearch();
			searchInput.focus();
		});

		const promptsViewToggle = document.getElementById('promptsViewToggle');
		const conversation = document.getElementById('conversation');
		const summarySection = document.getElementById('summaryBody').closest('details');
		const conversationSection = conversation.closest('details');

		function setReplyGroupExpanded(group, expanded) {
			group.classList.toggle('expanded', expanded);
			const button = document.querySelector('.reply-toggle[aria-controls="' + group.id + '"]');
			if (!button) {
				return;
			}
			const count = Number(button.dataset.count);
			button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
			button.textContent = (expanded ? 'Hide ' : 'Show ') + count + ' ' + pluralize(count, 'response', 'responses');
		}

		function setPromptCollapsed(turn, collapsed) {
			turn.classList.toggle('collapsed', collapsed);
			const button = turn.querySelector('.prompt-collapse-toggle');
			if (!button) {
				return;
			}
			button.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
			button.setAttribute('aria-label', collapsed ? 'Expand prompt' : 'Collapse prompt');
			button.textContent = collapsed ? '▶' : '▼';
		}

		function setPromptsView(enabled) {
			promptsViewToggle.setAttribute('aria-pressed', enabled ? 'true' : 'false');
			conversation.classList.toggle('prompts-view', enabled);
			for (const turn of conversation.querySelectorAll('.turn-request')) {
				if (!enabled) {
					setPromptCollapsed(turn, false);
					turn.querySelector('.prompt-collapse-toggle')?.remove();
					continue;
				}
				const promptToggle = document.createElement('button');
				promptToggle.type = 'button';
				promptToggle.className = 'prompt-collapse-toggle';
				promptToggle.setAttribute('aria-controls', turn.querySelector('.prompt-body').id);
				promptToggle.addEventListener('click', function () {
					setPromptCollapsed(turn, !turn.classList.contains('collapsed'));
				});
				turn.querySelector('.turn-header').prepend(promptToggle);
				setPromptCollapsed(turn, false);
			}
			if (!enabled) {
				return;
			}
			for (const group of conversation.querySelectorAll('.reply-group')) {
				setReplyGroupExpanded(group, false);
			}
			conversationSection.open = true;
			summarySection.open = false;
		}

		if (!promptsViewToggle.disabled) {
			promptsViewToggle.addEventListener('click', function () {
				setPromptsView(promptsViewToggle.getAttribute('aria-pressed') !== 'true');
			});
		}

		for (const replyToggle of conversation.querySelectorAll('.reply-toggle')) {
			replyToggle.addEventListener('click', function () {
				const group = document.getElementById(replyToggle.getAttribute('aria-controls'));
				if (group) {
					setReplyGroupExpanded(group, !group.classList.contains('expanded'));
				}
			});
		}

		updateSearchButtons();
	</script>
</body>
</html>`;
}

export class SessionViewerPanel {
	static currentPanel: SessionViewerPanel | undefined;

	private readonly panel: vscode.WebviewPanel;
	private readonly extensionUri: vscode.Uri;
	private filePath: string;
	private sessionTitle: string = '';
	private fileName: string = '';
	private session: ChatSession | undefined;
	private readonly disposables: vscode.Disposable[] = [];

	static createOrShow(
		session: ChatSession,
		extensionUri: vscode.Uri,
		storageDirectory: string,
		fileName: string,
	): void {
		const filePath = path.join(storageDirectory, fileName);
		const column = vscode.window.activeTextEditor?.viewColumn ?? vscode.ViewColumn.One;

		if (SessionViewerPanel.currentPanel) {
			SessionViewerPanel.currentPanel.update(session, filePath);
			SessionViewerPanel.currentPanel.panel.reveal(column);
			return;
		}

		const panel = vscode.window.createWebviewPanel(
			'session-control.sessionViewer',
			`Session: ${session.title}`,
			column,
			{
				enableScripts: true,
				localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')],
			},
		);

		SessionViewerPanel.currentPanel = new SessionViewerPanel(panel, extensionUri, filePath);
		SessionViewerPanel.currentPanel.update(session, filePath);
	}

	private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, filePath: string) {
		this.panel = panel;
		this.extensionUri = extensionUri;
		this.filePath = filePath;

		this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

		this.panel.webview.onDidReceiveMessage(
			(message: { command: string }) => {
				if (message.command === 'openRawJson') {
					void vscode.commands.executeCommand('vscode.open', vscode.Uri.file(this.filePath));
				}
			},
			null,
			this.disposables,
		);
	}

	update(session: ChatSession, filePath: string): void {
		this.filePath = filePath;
		this.session = session;
		this.sessionTitle = session.title;
		this.fileName = path.basename(filePath);
		this.panel.title = `Session: ${session.title}`;
		this.panel.webview.html = this.renderHtml(session, filePath);
	}

	getSessionTitle(): string {
		return this.sessionTitle;
	}

	getFileName(): string {
		return this.fileName;
	}

	getFilePath(): string {
		return this.filePath;
	}

	getSession(): ChatSession | undefined {
		return this.session;
	}

	getSessionProvider(): ChatSession['provider'] {
		return this.session?.provider;
	}

	private renderHtml(session: ChatSession, filePath: string): string {
		const nonce = getNonce();
		const cssUri = this.panel.webview.asWebviewUri(
			vscode.Uri.joinPath(this.extensionUri, 'media', 'session-viewer.css'),
		);
		return buildPageHtml(session, cssUri.toString(), this.panel.webview.cspSource, nonce, filePath);
	}

	dispose(): void {
		SessionViewerPanel.currentPanel = undefined;
		this.panel.dispose();
		for (const d of this.disposables) {
			d.dispose();
		}
		this.disposables.length = 0;
		this.sessionTitle = '';
		this.fileName = '';
		this.session = undefined;
	}
}
