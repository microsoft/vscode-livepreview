/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import assert from 'assert';
import sinon from 'sinon';
import vscode from 'vscode';
import { PreviewManager } from '../../editorPreview/previewManager';
import { MockTelemetryReporter } from './mocks/mockTelemetryReporter';
import { ConnectionManager } from '../../connectionInfo/connectionManager';
import { EndpointManager } from '../../infoManagers/endpointManager';
import { CustomExternalBrowser, SettingUtil } from '../../utils/settingsUtil';
import { makeSetting, testWorkspaces } from './common';
import { Connection } from '../../connectionInfo/connection';
import { WebviewComm } from '../../editorPreview/webviewComm';
import { ExternalBrowserUtils } from '../../utils/externalBrowserUtils';
import { PageHistory } from '../../editorPreview/pageHistoryTracker';
import { BrowserPreview } from '../../editorPreview/browserPreview';

describe('PreviewManager', () => {
	let sandbox: sinon.SinonSandbox;
	let previewManager: PreviewManager;
	let endpointManager: EndpointManager;
	let connection: Connection;

	const init = async (): Promise<void> => {
		sandbox = sinon.createSandbox();
		sandbox.stub(SettingUtil, 'GetConfig').returns(makeSetting({}));
	};

	before(async () => {
		await init();
		const extensionUri = vscode.Uri.file('c:/Users/TestUser/vscode-livepreview/');

		const telemetryReporter = new MockTelemetryReporter();
		const connectionManager = new ConnectionManager();
		connection = await connectionManager.createAndAddNewConnection(testWorkspaces[0]);
		endpointManager = new EndpointManager();

		previewManager = new PreviewManager(
			extensionUri,
			telemetryReporter,
			connectionManager,
			endpointManager,
			() => {
				// noop
			}
		);

	});

	after(async () => {
		await previewManager.currentPanel?.panel.dispose();
		previewManager.dispose();
		sandbox.restore();
	});

	afterEach(() => {
		// Restores bare `sinon.stub`/`sinon.spy` calls (tracked by sinon's default
		// sandbox) between tests, so later tests can re-stub the same methods.
		sinon.restore();
	});

	it("previews in embedded preview", async () => {
		const goToFile = sinon.spy(WebviewComm.prototype, 'goToFile');

		await previewManager.launchFileInEmbeddedPreview(undefined, connection,
			testWorkspaces[0].uri);
		const initialPanel = previewManager.currentPanel?.panel;
		await previewManager.launchFileInEmbeddedPreview(undefined, connection,
			vscode.Uri.joinPath(testWorkspaces[0].uri, "/index.html"));
		await previewManager.launchFileInEmbeddedPreview(undefined, connection,
			vscode.Uri.joinPath(testWorkspaces[0].uri, "/index.html"));
		await previewManager.launchFileInEmbeddedPreview(undefined, connection,
			vscode.Uri.joinPath(testWorkspaces[0].uri, "/page.html"));

		assert(previewManager.currentPanel?.panel === initialPanel); // ensure that the same panel was used the entire time
		assert.ok(goToFile.callCount === 4);
		assert(previewManager.previewActive);

		assert.ok(goToFile.getCall(0).calledWith('', false));
		assert.ok(goToFile.getCall(1).calledWith('/index.html', true));
		assert.ok(goToFile.getCall(2).calledWith('/index.html', true));
		assert.ok(goToFile.getCall(3).calledWith('/page.html', true));
	});

	it("previews in external preview (non-debug)", async () => {
		const openInBrowser = sinon.stub(ExternalBrowserUtils, 'openInBrowser');

		await previewManager.launchFileInExternalBrowser(false, connection,
			vscode.Uri.joinPath(testWorkspaces[0].uri, "/index.html"));

		assert.ok(openInBrowser.calledOnce);
		assert.ok(openInBrowser.getCall(0).calledWith(`http://${connection.host}:${connection.httpPort}/index.html`, CustomExternalBrowser.edge));
	});

	it("previews in external preview (debug)", async () => {
		const executeCommand = sinon.stub(vscode.commands, 'executeCommand');

		await previewManager.launchFileInExternalBrowser(true, connection,
			vscode.Uri.joinPath(testWorkspaces[0].uri, "/index.html"));

		assert.ok(executeCommand.calledOnce);
		assert.ok(executeCommand.getCall(0).calledWith('extension.js-debug.debugLink', `http://${connection.host}:${connection.httpPort}/index.html`));
	});

	it("keeps the Uri fragment when previewing a workspace file in the embedded preview", async () => {
		const goToFile = sinon.spy(WebviewComm.prototype, 'goToFile');

		await previewManager.launchFileInEmbeddedPreview(undefined, connection,
			vscode.Uri.joinPath(testWorkspaces[0].uri, "/index.html").with({ fragment: 'section2' }));

		assert.ok(goToFile.calledWith('/index.html#section2', true));
	});

	it("keeps the Uri fragment when previewing a loose file (outside any workspace) in the embedded preview", async () => {
		const connectionManager = new ConnectionManager();
		const looseConnection = await connectionManager.createAndAddNewConnection(undefined);
		const looseManager = new PreviewManager(
			vscode.Uri.file('c:/Users/TestUser/vscode-livepreview/'),
			new MockTelemetryReporter(),
			connectionManager,
			endpointManager,
			() => {
				// noop
			}
		);
		const goToFile = sinon.spy(WebviewComm.prototype, 'goToFile');

		await looseManager.launchFileInEmbeddedPreview(undefined, looseConnection,
			vscode.Uri.file('/home/user/loose/test.html').with({ fragment: 'section2' }));

		assert.ok(goToFile.calledOnce);
		assert.ok(goToFile.getCall(0).args[0].endsWith('#section2'));

		looseManager.currentPanel?.panel.dispose();
		looseManager.dispose();
		connectionManager.dispose();
	});

	it("keeps the Uri fragment when previewing in an external browser", async () => {
		const openInBrowser = sinon.stub(ExternalBrowserUtils, 'openInBrowser');

		await previewManager.launchFileInExternalBrowser(false, connection,
			vscode.Uri.joinPath(testWorkspaces[0].uri, "/index.html").with({ fragment: 'section2' }));

		assert.ok(openInBrowser.calledOnce);
		assert.ok(openInBrowser.getCall(0).calledWith(`http://${connection.host}:${connection.httpPort}/index.html#section2`, CustomExternalBrowser.edge));
	});

	it("puts the Uri fragment after the query string when using the integrated browser", async () => {
		sinon.stub(SettingUtil, 'shouldUseIntegratedBrowser').resolves(true);
		const executeCommand = sinon.stub(vscode.commands, 'executeCommand').resolves();

		await previewManager.launchFileInEmbeddedPreview(undefined, connection,
			vscode.Uri.joinPath(testWorkspaces[0].uri, "/index.html").with({ fragment: 'section2' }));

		assert.ok(executeCommand.calledOnce);
		const { url } = executeCommand.getCall(0).args[1];
		assert.strictEqual(url, `http://${connection.host}:${connection.httpPort}/index.html?vscode-livepreview=true#section2`);
	});
});

describe('PreviewManager Uri fragments in the embedded preview', () => {
	let sandbox: sinon.SinonSandbox;
	let connections: ConnectionManager;
	let endpoints: EndpointManager;
	let connection: Connection;
	let manager: PreviewManager;

	const file = (fragment?: string): vscode.Uri => {
		const uri = vscode.Uri.joinPath(testWorkspaces[0].uri, '/index.html');
		return fragment ? uri.with({ fragment }) : uri;
	};
	// Messages the webview script (media/main.js) sends to the extension.
	const receive = (panel: BrowserPreview, message: unknown): Promise<void> =>
		(panel as any)._handleWebviewMessage(message);
	const pageLoaded = (
		panel: BrowserPreview,
		pathname: string,
		hash = ''
	): Promise<void> =>
		receive(panel, {
			command: 'update-path',
			text: JSON.stringify({ path: { pathname, hash }, title: '' }),
		});

	beforeEach(async () => {
		sandbox = sinon.createSandbox();
		sandbox.stub(SettingUtil, 'GetConfig').returns(makeSetting({}));
		connections = new ConnectionManager();
		endpoints = new EndpointManager();
		connection = await connections.createAndAddNewConnection(testWorkspaces[0]);
		manager = new PreviewManager(
			vscode.Uri.file('c:/Users/TestUser/vscode-livepreview/'),
			new MockTelemetryReporter(),
			connections,
			endpoints,
			() => {
				// noop
			}
		);
	});

	afterEach(() => {
		manager.currentPanel?.panel.dispose();
		manager.dispose();
		connections.dispose();
		endpoints.dispose();
		sandbox.restore();
	});

	it('leaves loading the page, with its fragment, to the webview script', async () => {
		const goToFile = sandbox.spy(WebviewComm.prototype, 'goToFile');
		await manager.launchFileInEmbeddedPreview(
			undefined,
			connection,
			file('section2')
		);
		await goToFile.lastCall.returnValue;

		// The script sets `src` once the preview's styles have sized the frame.
		const iframe = /<iframe id="hostedContent"([^>]*)>/.exec(
			manager.currentPanel!.panel.webview.html
		)?.[1];
		assert.match(iframe ?? '', /^ data-src="http:\/\/[^"]+\/index\.html#section2"$/);
	});

	it('keeps the fragment when the webview reloads to add its window id', async () => {
		await manager.launchFileInEmbeddedPreview(
			undefined,
			connection,
			file('section2')
		);
		const goToFile = sandbox.spy(WebviewComm.prototype, 'goToFile');

		await receive(manager.currentPanel!, {
			command: 'get-window-id',
			id: 'window-1',
		});

		assert.strictEqual(
			goToFile.lastCall.args[0],
			'/index.html?serverWindowId=window-1#section2'
		);
	});

	it('reloads the address the webview was loaded with, even if an older page reports in meanwhile', async () => {
		await manager.launchFileInEmbeddedPreview(
			undefined,
			connection,
			file('section3')
		);
		const panel = manager.currentPanel!;
		let resolveHost!: (uri: vscode.Uri) => void;
		sandbox
			.stub(connection, 'resolveExternalHTTPUri')
			.returns(new Promise((resolve) => (resolveHost = resolve)));
		const goToFile = sandbox.spy(WebviewComm.prototype, 'goToFile');

		const windowId = receive(panel, {
			command: 'get-window-id',
			id: 'window-1',
		});
		await pageLoaded(panel, '/page.html');
		resolveHost(
			vscode.Uri.parse(`http://${connection.host}:${connection.httpPort}/`)
		);
		await windowId;

		assert.strictEqual(
			goToFile.lastCall.args[0],
			'/index.html?serverWindowId=window-1#section3'
		);
	});

	it('keeps the fragment the page reports so that later reloads return to it', async () => {
		await manager.launchFileInEmbeddedPreview(
			undefined,
			connection,
			file('section2')
		);
		const panel = manager.currentPanel!;

		await pageLoaded(panel, '/index.html', '#section3');

		assert.strictEqual(panel.currentAddress, '/index.html#section3');
	});

	it('does not add a history entry for the fragment once the page reports its pathname', async () => {
		const addHistory = sandbox.spy(PageHistory.prototype, 'addHistory');
		await manager.launchFileInEmbeddedPreview(
			undefined,
			connection,
			file('section2')
		);
		const panel = manager.currentPanel!;
		await pageLoaded(panel, '/index.html', '#section2');
		await manager.launchFileInEmbeddedPreview(
			undefined,
			connection,
			file('section3')
		);
		await pageLoaded(panel, '/index.html', '#section3');

		const added = addHistory.returnValues.filter(
			(response) => response !== undefined
		);
		assert.strictEqual(added.length, 1);
	});

	it('still treats an HTML page with a fragment as an HTML page', async () => {
		await manager.launchFileInEmbeddedPreview(undefined, connection, file());
		const postMessage = sandbox.spy(
			manager.currentPanel!.panel.webview,
			'postMessage'
		);

		await manager.launchFileInEmbeddedPreview(
			undefined,
			connection,
			file('section2')
		);

		// `set-url` is only sent for files that the live preview script cannot be injected into.
		assert.ok(
			postMessage
				.getCalls()
				.every((call) => call.args[0]?.command !== 'set-url')
		);
	});
});
