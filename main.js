/**
 * EasyDisk Manager - Main Process
 * Handles application lifecycle and IPC communication
 */

const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const diskController = require('./backend/diskController');

let mainWindow;

/**
 * Creates the main application window
 */
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#1a1a2e',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      enableRemoteModule: true
    },
    icon: path.join(__dirname, 'assets/icon.png')
  });

  // Load the main HTML file
  mainWindow.loadFile('index.html');

  // Open DevTools in development mode (comment out for production)
  // mainWindow.webContents.openDevTools();

  // Handle window close
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Initialize app when Electron is ready
app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    // On macOS, re-create window when dock icon is clicked
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

// Quit when all windows are closed (except on macOS)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// ==================== IPC HANDLERS ====================

/**
 * Handle request to get all disks and partitions
 */
ipcMain.handle('get-disks', async (event) => {
  try {
    const disks = await diskController.getDisks();
    return { success: true, data: disks };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

/**
 * Handle partition creation request
 */
ipcMain.handle('create-partition', async (event, diskId, size, fileSystem) => {
  try {
    // Show confirmation dialog
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'Create Partition',
      message: `Are you sure you want to create a new partition on ${diskId}?`,
      detail: `Size: ${size}GB\nFile System: ${fileSystem}\n\nThis operation may affect existing data.`,
      buttons: ['Cancel', 'Create'],
      defaultId: 0,
      cancelId: 0
    });

    if (result.response === 1) {
      const createResult = await diskController.createPartition(diskId, size, fileSystem);
      return { success: true, data: createResult };
    } else {
      return { success: false, error: 'Operation cancelled by user' };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
});

/**
 * Handle partition deletion request
 */
ipcMain.handle('delete-partition', async (event, diskId, partitionId) => {
  try {
    // Show critical warning dialog
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: 'Delete Partition',
      message: `⚠️ WARNING: Delete partition ${partitionId} on ${diskId}?`,
      detail: 'ALL DATA ON THIS PARTITION WILL BE PERMANENTLY LOST!\n\nThis action cannot be undone.',
      buttons: ['Cancel', 'Delete'],
      defaultId: 0,
      cancelId: 0
    });

    if (result.response === 1) {
      const deleteResult = await diskController.deletePartition(diskId, partitionId);
      return { success: true, data: deleteResult };
    } else {
      return { success: false, error: 'Operation cancelled by user' };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
});

/**
 * Handle partition resize request
 */
ipcMain.handle('resize-partition', async (event, diskId, partitionId, newSize) => {
  try {
    // Show confirmation dialog
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'Resize Partition',
      message: `Resize partition ${partitionId} on ${diskId}?`,
      detail: `New Size: ${newSize}GB\n\nResizing may take several minutes and could affect data.`,
      buttons: ['Cancel', 'Resize'],
      defaultId: 0,
      cancelId: 0
    });

    if (result.response === 1) {
      const resizeResult = await diskController.resizePartition(diskId, partitionId, newSize);
      return { success: true, data: resizeResult };
    } else {
      return { success: false, error: 'Operation cancelled by user' };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
});

/**
 * Handle partition merge request
 */
ipcMain.handle('merge-partitions', async (event, diskId, partition1, partition2) => {
  try {
    // Show critical warning dialog
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: 'Merge Partitions',
      message: `⚠️ WARNING: Merge ${partition1} and ${partition2}?`,
      detail: 'Data from one partition will be lost!\n\nThis action cannot be undone.',
      buttons: ['Cancel', 'Merge'],
      defaultId: 0,
      cancelId: 0
    });

    if (result.response === 1) {
      const mergeResult = await diskController.mergePartitions(diskId, partition1, partition2);
      return { success: true, data: mergeResult };
    } else {
      return { success: false, error: 'Operation cancelled by user' };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
});

/**
 * Handle format partition request
 */
ipcMain.handle('format-partition', async (event, diskId, partitionId, fileSystem) => {
  try {
    // Show critical warning dialog
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: 'Format Partition',
      message: `⚠️ WARNING: Format partition ${partitionId}?`,
      detail: `File System: ${fileSystem}\n\nALL DATA WILL BE PERMANENTLY DELETED!`,
      buttons: ['Cancel', 'Format'],
      defaultId: 0,
      cancelId: 0
    });

    if (result.response === 1) {
      const formatResult = await diskController.formatPartition(diskId, partitionId, fileSystem);
      return { success: true, data: formatResult };
    } else {
      return { success: false, error: 'Operation cancelled by user' };
    }
  } catch (error) {
    return { success: false, error: error.message };
  }
});

/**
 * Check if app is running with admin privileges
 */
ipcMain.handle('check-admin', async (event) => {
  try {
    const isAdmin = await diskController.checkAdminPrivileges();
    return { success: true, isAdmin };
  } catch (error) {
    return { success: false, error: error.message };
  }
});