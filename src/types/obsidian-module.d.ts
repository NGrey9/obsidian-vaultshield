interface DomElementInfo {
  cls?: string | string[];
  text?: string | DocumentFragment;
  attr?: Record<string, string | number | boolean | null>;
  title?: string;
  href?: string;
  type?: string;
  value?: string;
  placeholder?: string;
  parent?: Node;
}

interface HTMLElement {
  empty(): void;
  addClass(...classes: string[]): void;
  removeClass(...classes: string[]): void;
  setText(val: string | DocumentFragment): void;
  createEl<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    o?: DomElementInfo | string,
    callback?: (el: HTMLElementTagNameMap[K]) => void,
  ): HTMLElementTagNameMap[K];
  createDiv(
    o?: DomElementInfo | string,
    callback?: (el: HTMLDivElement) => void,
  ): HTMLDivElement;
  createSpan(
    o?: DomElementInfo | string,
    callback?: (el: HTMLSpanElement) => void,
  ): HTMLSpanElement;
}

declare module 'obsidian' {
  export interface PluginManifest {
    id: string;
    name: string;
    version: string;
    minAppVersion: string;
    description: string;
    author: string;
    authorUrl?: string;
    fundingUrl?: string;
    isDesktopOnly?: boolean;
  }

  export interface EventRef {}

  export interface EditorPosition {
    line: number;
    ch: number;
  }

  export interface Editor {
    getValue(): string;
    setValue(content: string): void;
    getSelection(): string;
    replaceSelection(replacement: string, origin?: string): void;
    somethingSelected(): boolean;
    setCursor(pos: EditorPosition | number, ch?: number): void;
    scrollIntoView(
      range: { from: EditorPosition; to: EditorPosition },
      center?: boolean,
    ): void;
  }

  export abstract class TAbstractFile {
    vault: Vault;
    path: string;
    name: string;
  }

  export class TFile extends TAbstractFile {
    basename: string;
    extension: string;
    stat: { ctime: number; mtime: number; size: number };
  }

  export class Vault {
    getMarkdownFiles(): TFile[];
    cachedRead(file: TFile): Promise<string>;
    read(file: TFile): Promise<string>;
    modify(file: TFile, data: string): Promise<void>;
    create(path: string, data: string): Promise<TFile>;
    getAbstractFileByPath(path: string): TAbstractFile | null;
    adapter: {
      exists(normalizedPath: string): Promise<boolean>;
      write(normalizedPath: string, data: string): Promise<void>;
    };
  }

  export class MarkdownView {
    editor: Editor;
    file: TFile | null;
  }

  export class WorkspaceLeaf {
    view: unknown;
    openFile(file: TFile, openState?: Record<string, unknown>): Promise<void>;
  }

  export class Workspace {
    getActiveViewOfType<T>(type: new (...args: never[]) => T): T | null;
    getActiveFile(): TFile | null;
    getLeaf(newLeaf?: boolean | string): WorkspaceLeaf;
    on(name: string, callback: (...args: unknown[]) => unknown): EventRef;
  }

  export class App {
    vault: Vault;
    workspace: Workspace;
  }

  export interface Command {
    id: string;
    name: string;
    callback?: () => unknown;
    editorCallback?: (editor: Editor, view: MarkdownView) => unknown;
    checkCallback?: (checking: boolean) => boolean | void;
    editorCheckCallback?: (
      checking: boolean,
      editor: Editor,
      view: MarkdownView,
    ) => boolean | void;
  }

  export abstract class Plugin {
    app: App;
    manifest: PluginManifest;
    constructor(app: App, manifest: PluginManifest);
    onload(): Promise<void> | void;
    onunload(): void;
    loadData(): Promise<unknown>;
    saveData(data: unknown): Promise<void>;
    addCommand(command: Command): Command;
    addRibbonIcon(
      icon: string,
      title: string,
      callback: (evt: MouseEvent) => unknown,
    ): HTMLElement;
    addStatusBarItem(): HTMLElement;
    addSettingTab(settingTab: PluginSettingTab): void;
    registerEvent(eventRef: EventRef): void;
  }

  export abstract class PluginSettingTab {
    app: App;
    containerEl: HTMLElement;
    constructor(app: App, plugin: Plugin);
    display(): void;
    hide(): void;
  }

  export class ToggleComponent {
    setValue(on: boolean): this;
    setDisabled(disabled: boolean): this;
    onChange(callback: (value: boolean) => unknown): this;
  }

  export class TextComponent {
    inputEl: HTMLInputElement;
    setPlaceholder(placeholder: string): this;
    setValue(value: string): this;
    setDisabled(disabled: boolean): this;
    onChange(callback: (value: string) => unknown): this;
  }

  export class TextAreaComponent {
    inputEl: HTMLTextAreaElement;
    setPlaceholder(placeholder: string): this;
    setValue(value: string): this;
    setDisabled(disabled: boolean): this;
    onChange(callback: (value: string) => unknown): this;
  }

  export class ButtonComponent {
    buttonEl: HTMLButtonElement;
    setButtonText(name: string): this;
    setCta(): this;
    setWarning(): this;
    setDisabled(disabled: boolean): this;
    onClick(cb: (evt: MouseEvent) => unknown): this;
  }

  export class DropdownComponent {
    addOption(value: string, display: string): this;
    setValue(value: string): this;
    setDisabled(disabled: boolean): this;
    onChange(callback: (value: string) => unknown): this;
  }

  export class Setting {
    settingEl: HTMLElement;
    descEl: HTMLElement;
    constructor(containerEl: HTMLElement);
    setName(name: string | DocumentFragment): this;
    setDesc(desc: string | DocumentFragment): this;
    setHeading(): this;
    setClass(cls: string): this;
    setDisabled(disabled: boolean): this;
    addToggle(cb: (component: ToggleComponent) => unknown): this;
    addText(cb: (component: TextComponent) => unknown): this;
    addTextArea(cb: (component: TextAreaComponent) => unknown): this;
    addButton(cb: (component: ButtonComponent) => unknown): this;
    addDropdown(cb: (component: DropdownComponent) => unknown): this;
  }

  export class Modal {
    app: App;
    contentEl: HTMLElement;
    modalEl: HTMLElement;
    titleEl: HTMLElement;
    constructor(app: App);
    open(): void;
    close(): void;
    onOpen(): void;
    onClose(): void;
  }

  export class Notice {
    constructor(message: string | DocumentFragment, timeout?: number);
    setMessage(message: string | DocumentFragment): this;
    hide(): void;
  }

  export interface RequestUrlParam {
    url: string;
    method?: string;
    contentType?: string;
    body?: string | ArrayBuffer;
    headers?: Record<string, string>;
    throw?: boolean;
  }

  export interface RequestUrlResponse {
    status: number;
    headers: Record<string, string>;
    arrayBuffer: ArrayBuffer;
    json: unknown;
    text: string;
  }

  export function requestUrl(
    request: RequestUrlParam | string,
  ): Promise<RequestUrlResponse>;

  export const Platform: {
    isDesktop: boolean;
    isMobile: boolean;
    isIosApp: boolean;
    isAndroidApp: boolean;
  };
}


