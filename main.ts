import { App, Plugin, PluginSettingTab, Setting, TFile, TFolder, Notice } from 'obsidian';

interface LinkerSettings {
  notesDirectory: string;
  mocDirectory: string;
  listOfOriginDirectories: string[];
  excludedDirs: string[];
}

export default class LinkerPlugin extends Plugin {
  	settings: LinkerSettings;

	async onload() {
		console.log("Linker plugin loaded");

		// Load settings from storage (if available)
		this.settings = await this.loadData() || {
		notesDirectory: "", // Empty means vault root
		mocDirectory: "",
		listOfOriginDirectories: [],
		excludedDirs: []
		};

		// Add ribbon icon to start linking process
		this.addRibbonIcon('link', 'Link Notes', async () => {
			try {
				// Use vault root if notesDirectory is empty
				const notesDir = this.settings.notesDirectory || "";
				const updatedFiles = await this.linkNotes(notesDir, this.settings.excludedDirs);
				new Notice(`Note linking completed! ${updatedFiles.length} files updated.`);
			} catch (error) {
				new Notice('Error linking notes: ' + error.message);
				console.error('Error linking notes:', error);
			}
		});

		// // Add ribbon icon to link MOCs
		// this.addRibbonIcon('folder-tree', 'Link MOCs', async () => {
		// 	try {
		// 		if (!this.settings.mocDirectory || this.settings.listOfOriginDirectories.length === 0) {
		// 			new Notice('Please configure MOC directory and origin directories in plugin settings first!');
		// 			return;
		// 		}
		// 		await this.linkMocs(this.settings.listOfOriginDirectories, this.settings.mocDirectory);
		// 		new Notice('MOC linking completed!');
		// 	} catch (error) {
		// 		new Notice('Error linking MOCs: ' + error.message);
		// 		console.error('Error linking MOCs:', error);
		// 	}
		// });

		// Add settings tab to the plugin options
		this.addSettingTab(new LinkerSettingTab(this.app, this));
	}

	// Define the Settings Tab for user input
	async saveSettings() {
		await this.saveData(this.settings);
	}

	// Equivalent to list_files_of_directory_and_subdirectories in Python
	listFilesOfDirectoryAndSubdirectories(sourceDirectory: string): string[] {
		const folder = this.app.vault.getAbstractFileByPath(sourceDirectory);
		if (!folder || !(folder instanceof TFolder)) {
			return [];
		}

		const files: string[] = [];
		const addFilesRecursively = (currentFolder: TFolder) => {
			for (const child of currentFolder.children) {
				if (child instanceof TFile) {
					files.push(child.name);
				} else if (child instanceof TFolder) {
					addFilesRecursively(child);
				}
			}
		};

		addFilesRecursively(folder);
		return files;
	}

	// Equivalent to count_lines in Python
	async countLines(filePath: string): Promise<number> {
		const file = this.app.vault.getAbstractFileByPath(filePath);
		if (!file || !(file instanceof TFile)) {
			return 0;
		}
		
		try {
			const content = await this.app.vault.cachedRead(file);
			return content.split('\n').length;
		} catch {
			return 0;
		}
	}

	// Equivalent to check_if_moc_file_exists_and_link_notes in Python
	async checkIfMocFileExistsAndLinkNotes(mocDirectory: string, originDirectory: string): Promise<void> {
		const originName = originDirectory.split('/').pop() || originDirectory;
		const mocFilename = `!MOC - ${originName}.md`;
		const mocFilePath = `${mocDirectory}/${mocFilename}`;

		let mocFile = this.app.vault.getAbstractFileByPath(mocFilePath);
		let isNewFile = false;

		// If MOC file doesn't exist - create one
		if (!mocFile) {
			isNewFile = true;
			mocFile = await this.app.vault.create(mocFilePath, "---\ntags:\n- moc\n---\n---\n");
		}

		if (!(mocFile instanceof TFile)) return;

		let mocFileContent = await this.app.vault.read(mocFile);

		// Get all files from origin directory
		const originFiles = this.listFilesOfDirectoryAndSubdirectories(originDirectory);

		// Check for missing links
		const missingLinks: string[] = [];
		for (const file of originFiles) {
			const fileBase = file.replace(/\.[^/.]+$/, ""); // Remove extension (equivalent to Path.stem)
			if (!mocFileContent.includes(`[[${fileBase}]]`)) {
				missingLinks.push(`[[${fileBase}]]`);
			}
		}

		if (missingLinks.length === 0) {
			console.log("INFO - Everything is already linked");
			return;
		} else {
			let appendContent = "";
			if (isNewFile) {
				let counter = 1;
				for (const link of missingLinks) {
					appendContent += `${counter}. ${link}\n`;
					counter++;
				}
			} else {
				const currentLines = mocFileContent.split('\n').length;
				let counter = currentLines - 4; // Subtract header lines
				for (const link of missingLinks) {
					appendContent += `${counter}. ${link}\n`;
					counter++;
				}
			}
			
			await this.app.vault.modify(mocFile, mocFileContent + appendContent);
			console.log(`INFO - ${missingLinks.length} have been added to ${mocFilename}`);
		}
	}

	// Equivalent to link_mocs in Python
	async linkMocs(listOfOriginDirectories: string[], mocDirectory: string): Promise<void> {
		console.log("INFO - START");
		for (const itemPath of listOfOriginDirectories) {
			const originName = itemPath.split('/').pop() || itemPath;
			console.log(`\nINFO - Now linking: ${originName}`);
			await this.checkIfMocFileExistsAndLinkNotes(mocDirectory, itemPath);
		}
		console.log("INFO - DONE\n");
	}

	// Equivalent to get_md_files in Python
	getMdFiles(notesDirectory: string, recursive: boolean = true, excludedDirs: string[] = []): TFile[] {
		let rootFolder: TFolder;
		
		if (!notesDirectory || notesDirectory === "") {
			// Use vault root if no directory specified
			rootFolder = this.app.vault.getRoot();
		} else {
			// Remove any absolute path prefixes and work only with vault-relative paths
			let relativePath = notesDirectory;
			
			// If it's an absolute path, warn user and use vault root
			if (notesDirectory.includes(':') || notesDirectory.startsWith('/') || notesDirectory.startsWith('\\')) {
				console.warn(`WARNING - Absolute paths are not supported. Please use paths relative to your vault root. Using vault root instead of: ${notesDirectory}`);
				new Notice('Please use paths relative to your vault root in plugin settings!');
				rootFolder = this.app.vault.getRoot();
			} else {
				const folder = this.app.vault.getAbstractFileByPath(relativePath);
				if (!folder || !(folder instanceof TFolder)) {
					// Try to find the folder by name if path doesn't work
					const allFolders = this.app.vault.getAllLoadedFiles().filter(f => f instanceof TFolder) as TFolder[];
					const foundFolder = allFolders.find(f => f.name === relativePath || f.path === relativePath);
					
					if (!foundFolder) {
						console.error(`ERROR - Directory: ${relativePath} not found in vault! Using vault root instead.`);
						new Notice(`Directory "${relativePath}" not found in vault! Using vault root instead.`);
						rootFolder = this.app.vault.getRoot();
					} else {
						rootFolder = foundFolder;
					}
				} else {
					rootFolder = folder;
				}
			}
		}

		const files: TFile[] = [];
		const processFolder = (folder: TFolder) => {
			// Check if current directory is excluded
			const currentDirName = folder.name;
			const currentDirPath = folder.path;
			const isCurrentDirExcluded = excludedDirs.some(excludedDir =>
				currentDirName === excludedDir || currentDirPath === excludedDir
			);

			// Process all children of this folder
			for (const child of folder.children) {
				if (child instanceof TFile && child.extension === 'md') {
					// If current directory is not excluded, process its files
					if (!isCurrentDirExcluded) {
						files.push(child);
					}
				} else if (child instanceof TFolder && recursive) {
					// Always recursively process child directories
					// The exclusion check will happen when we process each child
					processFolder(child);
				}
			}
		};

		processFolder(rootFolder);
		return files;
	}

	// Equivalent to link_notes in Python
	async linkNotes(notesDirectory: string, excludedDirs: string[]): Promise<TFile[]> {
		// Get all markdown files (including those in excluded directories for title collection)
		const allFiles = this.getMdFiles(notesDirectory, true, []);
		
		// Get files that should be processed (excluding excluded directories)
		const filesToProcess = this.getMdFiles(notesDirectory, true, excludedDirs);
		
		if (!filesToProcess.length) {
			console.error("ERROR - No '.md' files found. (check directory path / subdirectories).");
			return [];
		}

		// Get unique titles from ALL files (including excluded directories) for linking
		const titles = [...new Set(allFiles.map(file => file.basename))].sort((a, b) => b.length - a.length);
		const updatedFiles: TFile[] = [];

		// Only process files that are NOT in excluded directories
		for (const file of filesToProcess) {
			const content = await this.app.vault.read(file);
			const newLines: string[] = [];

			for (const line of content.split('\n')) {
				// Skip headers (#)
				if (line.trim().startsWith('#')) {
					newLines.push(line);
					continue;
				}

				// Link only unlinked parts
				let updatedLine = line;
				for (const title of titles) {
					if (title === file.basename) continue; // don't link to itself
					if (updatedLine.includes(`[[${title}]]`)) continue; // if [[title]] exists, skip

					// Regex: find title as a separate fragment, but not inside [[...]]
					const escapedTitle = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
					const pattern = new RegExp(`(?<!\\[\\[)\\b${escapedTitle}\\b(?!\\]\\])`, 'g');
					updatedLine = updatedLine.replace(pattern, `[[${title}]]`);
				}

				newLines.push(updatedLine);
			}

			const newContent = newLines.join('\n');
			if (newContent !== content) {
				await this.app.vault.modify(file, newContent);
				updatedFiles.push(file);
				console.log(`Updated: ${file.name}`);
			}
		}

		console.log(`${updatedFiles.length} files have been updated!`);
		return updatedFiles;
	}
}

class LinkerSettingTab extends PluginSettingTab {
	plugin: LinkerPlugin;

	constructor(app: App, plugin: LinkerPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;

		// Clear existing content in the settings container
		containerEl.empty();

		// Add settings for Notes Directory
		// new Setting(containerEl)
		// .setName('Notes Directory')
		// .setDesc('Directory where your notes are stored (relative to vault root). Leave empty to use entire vault.')
		// .addText(text => text
		// 	.setPlaceholder('e.g., Notes or leave empty for vault root')
		// 	.setValue(this.plugin.settings.notesDirectory)
		// 	.onChange(async (value) => {
		// 	this.plugin.settings.notesDirectory = value;
		// 	await this.plugin.saveSettings();
		// 	}));

		// // Add settings for MOC Directory
		// new Setting(containerEl)
		// .setName('MOC Directory')
		// .setDesc('Directory where MOC files will be created (relative to vault root).')
		// .addText(text => text
		// 	.setPlaceholder('e.g., 6 - MOCS')
		// 	.setValue(this.plugin.settings.mocDirectory)
		// 	.onChange(async (value) => {
		// 	this.plugin.settings.mocDirectory = value;
		// 	await this.plugin.saveSettings();
		// 	}));

		// // Add settings for list of origin directories
		// new Setting(containerEl)
		// .setName('Origin Directories')
		// .setDesc('List of directories containing notes for MOC linking (one per line, relative to vault root).')
		// .addTextArea(textArea => textArea
		// 	.setPlaceholder('e.g.:\n3 - Full Notes/Programming\n3 - Full Notes/Work')
		// 	.setValue(this.plugin.settings.listOfOriginDirectories.join('\n'))
		// 	.onChange(async (value) => {
		// 	this.plugin.settings.listOfOriginDirectories = value.split('\n').map(dir => dir.trim()).filter(dir => dir.length > 0);
		// 	await this.plugin.saveSettings();
		// 	}));

		// Add settings for excluded directories
		const excludedDirsSetting = new Setting(containerEl)
			.setName('Excluded Directories')
			.setDesc(`Select directories to exclude from the linking process. Currently selected: ${this.plugin.settings.excludedDirs.length} directories`);

		// Get all directories in the vault
		const allFolders = this.app.vault.getAllLoadedFiles()
			.filter(f => f instanceof TFolder)
			.map(f => f.path)
			.sort();

		// Create expandable header
		const expandHeader = excludedDirsSetting.settingEl.createDiv();
		expandHeader.style.marginTop = '10px';
		expandHeader.style.cursor = 'pointer';
		expandHeader.style.padding = '8px';
		expandHeader.style.border = '1px solid var(--background-modifier-border)';
		expandHeader.style.borderRadius = '4px';
		expandHeader.style.backgroundColor = 'var(--background-secondary)';
		expandHeader.style.display = 'flex';
		expandHeader.style.alignItems = 'center';
		expandHeader.style.justifyContent = 'space-between';
		expandHeader.style.width = '250px';

		const headerText = expandHeader.createSpan();
		headerText.textContent = 'Click to expand directory selection';
		headerText.style.fontWeight = 'semibold';

		const expandIcon = expandHeader.createSpan();
		expandIcon.textContent = '▶';
		expandIcon.style.marginLeft = '5px';
		expandIcon.style.transition = 'transform 0.2s';

		// Create collapsible container for checkboxes
		const checkboxContainer = document.createElement('div');
		checkboxContainer.style.maxHeight = 'none';
		checkboxContainer.style.overflowY = 'visible';
		checkboxContainer.style.border = '1px solid var(--background-modifier-border)';
		checkboxContainer.style.borderRadius = '4px';
		checkboxContainer.style.padding = '8px';
		checkboxContainer.style.backgroundColor = 'var(--background-primary)';

		let isExpanded = false;

		// Create container for expanded content
		const expandedContainer = excludedDirsSetting.settingEl.createDiv();
		expandedContainer.style.display = 'none'; // Initially hidden
		expandedContainer.style.marginTop = '10px';

		// Create collapse header (shown when expanded)
		const collapseHeader = expandedContainer.createDiv();
		collapseHeader.style.cursor = 'pointer';
		collapseHeader.style.padding = '8px';
		collapseHeader.style.border = '1px solid var(--background-modifier-border)';
		collapseHeader.style.borderRadius = '4px';
		collapseHeader.style.backgroundColor = 'var(--background-secondary)';
		collapseHeader.style.display = 'flex';
		collapseHeader.style.alignItems = 'center';
		collapseHeader.style.justifyContent = 'space-between';
		collapseHeader.style.width = '100%';
		collapseHeader.style.marginBottom = '15px';

		const collapseHeaderText = collapseHeader.createSpan();
		collapseHeaderText.textContent = 'Click to collapse directory selection';
		collapseHeaderText.style.fontWeight = 'semibold';

		const collapseIcon = collapseHeader.createSpan();
		collapseIcon.textContent = '▼';
		collapseIcon.style.marginLeft = '5px';

		// Move checkbox container to expanded container
		expandedContainer.appendChild(checkboxContainer);

		// Toggle expand/collapse for expand header
		expandHeader.addEventListener('click', () => {
			isExpanded = true;
			expandHeader.style.display = 'none';
			expandedContainer.style.display = 'block';
		});

		// Toggle expand/collapse for collapse header
		collapseHeader.addEventListener('click', () => {
			isExpanded = false;
			expandHeader.style.display = 'flex';
			expandedContainer.style.display = 'none';
		});

		// Add checkboxes for each directory
		allFolders.forEach(folderPath => {
			const checkboxDiv = checkboxContainer.createDiv();
			checkboxDiv.style.display = 'flex';
			checkboxDiv.style.alignItems = 'center';
			checkboxDiv.style.marginBottom = '4px';

			const checkbox = checkboxDiv.createEl('input', {
				type: 'checkbox'
			});
			checkbox.checked = this.plugin.settings.excludedDirs.includes(folderPath);
			checkbox.style.marginRight = '8px';

			const label = checkboxDiv.createEl('label');
			label.textContent = folderPath;
			label.style.cursor = 'pointer';
			label.style.userSelect = 'none';

			// Handle checkbox changes
			const updateExcludedDirs = async () => {
				if (checkbox.checked) {
					if (!this.plugin.settings.excludedDirs.includes(folderPath)) {
						this.plugin.settings.excludedDirs.push(folderPath);
					}
				} else {
					this.plugin.settings.excludedDirs = this.plugin.settings.excludedDirs.filter(dir => dir !== folderPath);
				}
				await this.plugin.saveSettings();
				// Update description with current count
				excludedDirsSetting.setDesc(`Select directories to exclude from the linking process. Currently selected: ${this.plugin.settings.excludedDirs.length} directories`);
			};

			checkbox.addEventListener('change', updateExcludedDirs);
			label.addEventListener('click', async () => {
				checkbox.checked = !checkbox.checked;
				await updateExcludedDirs();
			});
		});

		// Add "Select All" and "Clear All" buttons
		const buttonContainer = checkboxContainer.createDiv();
		buttonContainer.style.marginTop = '10px';
		buttonContainer.style.display = 'flex';
		buttonContainer.style.gap = '8px';
		buttonContainer.style.borderTop = '1px solid var(--background-modifier-border)';
		buttonContainer.style.paddingTop = '8px';

		const selectAllBtn = buttonContainer.createEl('button', {
			text: 'Select All'
		});
		selectAllBtn.style.padding = '4px 8px';
		selectAllBtn.style.fontSize = '12px';
		selectAllBtn.addEventListener('click', async () => {
			this.plugin.settings.excludedDirs = [...allFolders];
			await this.plugin.saveSettings();
			// Update checkboxes
			checkboxContainer.querySelectorAll('input[type="checkbox"]').forEach((cb: HTMLInputElement) => {
				cb.checked = true;
			});
			// Update description
			excludedDirsSetting.setDesc(`Select directories to exclude from the linking process. Currently selected: ${this.plugin.settings.excludedDirs.length} directories`);
		});

		const clearAllBtn = buttonContainer.createEl('button', {
			text: 'Clear All'
		});
		clearAllBtn.style.padding = '4px 8px';
		clearAllBtn.style.fontSize = '12px';
		clearAllBtn.addEventListener('click', async () => {
			this.plugin.settings.excludedDirs = [];
			await this.plugin.saveSettings();
			// Update checkboxes
			checkboxContainer.querySelectorAll('input[type="checkbox"]').forEach((cb: HTMLInputElement) => {
				cb.checked = false;
			});
			// Update description
			excludedDirsSetting.setDesc(`Select directories to exclude from the linking process. Currently selected: ${this.plugin.settings.excludedDirs.length} directories`);
		});
	}
}
