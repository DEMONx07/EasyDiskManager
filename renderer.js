/**
 * EasyDisk Manager - Renderer Process
 * Handles UI interactions and IPC communication with main process
 */

const { ipcRenderer } = require('electron');

// ==================== STATE MANAGEMENT ====================
let currentDisks = [];
let selectedPartition = null;
let selectedDisk = null;

// ==================== DOM ELEMENTS ====================
const disksContainer = document.getElementById('disksContainer');
const statusMessage = document.getElementById('statusMessage');
const progressContainer = document.getElementById('progressContainer');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const adminStatus = document.getElementById('adminStatus');

// Buttons
const refreshBtn = document.getElementById('refreshBtn');
const createPartBtn = document.getElementById('createPartBtn');
const deletePartBtn = document.getElementById('deletePartBtn');
const resizePartBtn = document.getElementById('resizePartBtn');
const mergePartBtn = document.getElementById('mergePartBtn');

// Modals
const createModal = document.getElementById('createModal');
const resizeModal = document.getElementById('resizeModal');

// ==================== INITIALIZATION ====================
/**
 * Initialize the application
 */
async function init() {
  setupEventListeners();
  await checkAdminPrivileges();
  await loadDisks();
}

/**
 * Setup all event listeners
 */
function setupEventListeners() {
  // Toolbar buttons
  refreshBtn.addEventListener('click', loadDisks);
  createPartBtn.addEventListener('click', showCreateModal);
  deletePartBtn.addEventListener('click', deleteSelectedPartition);
  resizePartBtn.addEventListener('click', showResizeModal);
  mergePartBtn.addEventListener('click', mergePartitions);

  // Create Modal
  document.getElementById('createModalClose').addEventListener('click', hideCreateModal);
  document.getElementById('createCancelBtn').addEventListener('click', hideCreateModal);
  document.getElementById('createConfirmBtn').addEventListener('click', confirmCreatePartition);

  // Resize Modal
  document.getElementById('resizeModalClose').addEventListener('click', hideResizeModal);
  document.getElementById('resizeCancelBtn').addEventListener('click', hideResizeModal);
  document.getElementById('resizeConfirmBtn').addEventListener('click', confirmResizePartition);

  // Click outside modal to close
  createModal.addEventListener('click', (e) => {
    if (e.target === createModal) hideCreateModal();
  });
  resizeModal.addEventListener('click', (e) => {
    if (e.target === resizeModal) hideResizeModal();
  });
}

// ==================== ADMIN PRIVILEGES ====================
/**
 * Check if the app is running with admin privileges
 */
async function checkAdminPrivileges() {
  try {
    const result = await ipcRenderer.invoke('check-admin');
    const statusDot = adminStatus.querySelector('.status-dot');
    const statusText = adminStatus.querySelector('.status-text');

    if (result.success && result.isAdmin) {
      statusDot.classList.add('admin');
      statusText.textContent = 'Admin Privileges';
    } else {
      statusDot.classList.add('no-admin');
      statusText.textContent = 'No Admin Privileges';
      showStatus('⚠️ Running without admin privileges. Some operations may fail.', 'warning');
    }
  } catch (error) {
    console.error('Error checking admin privileges:', error);
  }
}

// ==================== DISK LOADING ====================
/**
 * Load all disks and partitions
 */
async function loadDisks() {
  showLoading();
  showStatus('Loading disk information...');

  try {
    const result = await ipcRenderer.invoke('get-disks');

    if (result.success) {
      currentDisks = result.data;
      renderDisks(currentDisks);
      showStatus(`✅ Loaded ${currentDisks.length} disk(s)`);
    } else {
      showError('Failed to load disks: ' + result.error);
    }
  } catch (error) {
    showError('Error loading disks: ' + error.message);
  }
}

/**
 * Show loading state
 */
function showLoading() {
  disksContainer.innerHTML = `
    <div class="loading">
      <div class="spinner"></div>
      <p>Loading disk information...</p>
    </div>
  `;
}

/**
 * Render disks to the UI
 */
function renderDisks(disks) {
  if (!disks || disks.length === 0) {
    disksContainer.innerHTML = `
      <div class="empty-state">
        <div class="icon">💿</div>
        <p>No disks found</p>
        <p>Make sure you're running with administrator privileges</p>
      </div>
    `;
    return;
  }

  disksContainer.innerHTML = '';

  disks.forEach(disk => {
    const diskCard = createDiskCard(disk);
    disksContainer.appendChild(diskCard);
  });

  // Populate disk select dropdown
  populateDiskSelect(disks);
}

/**
 * Create a disk card element
 */
function createDiskCard(disk) {
  const card = document.createElement('div');
  card.className = 'disk-card';

  const header = document.createElement('div');
  header.className = 'disk-header';
  header.innerHTML = `
    <div class="disk-title">💾 ${disk.name || disk.id}</div>
    <div class="disk-size">${disk.size || 'Unknown size'}</div>
  `;

  const partitionsList = document.createElement('div');
  partitionsList.className = 'partitions-list';

  if (disk.partitions && disk.partitions.length > 0) {
    disk.partitions.forEach(partition => {
      const partItem = createPartitionItem(disk, partition);
      partitionsList.appendChild(partItem);
    });
  } else {
    partitionsList.innerHTML = '<p style="color: var(--text-secondary);">No partitions found</p>';
  }

  card.appendChild(header);
  card.appendChild(partitionsList);

  return card;
}

/**
 * Create a partition item element
 */
function createPartitionItem(disk, partition) {
  const item = document.createElement('div');
  item.className = 'partition-item';
  item.dataset.diskId = disk.id;
  item.dataset.partitionId = partition.id;

  const isSystem = partition.type && partition.type.toLowerCase().includes('system');

  item.innerHTML = `
    <div class="partition-header">
      <div class="partition-name">${partition.name || partition.id}</div>
      <span class="partition-badge ${isSystem ? 'badge-system' : 'badge-primary'}">
        ${partition.type || 'Unknown'}
      </span>
    </div>
    <div class="partition-info">
      <div class="info-item">
        <span class="info-label">Size</span>
        <span class="info-value">${partition.size || 'N/A'}</span>
      </div>
      <div class="info-item">
        <span class="info-label">Used</span>
        <span class="info-value">${partition.used || 'N/A'}</span>
      </div>
      <div class="info-item">
        <span class="info-label">File System</span>
        <span class="info-value">${partition.fileSystem || 'N/A'}</span>
      </div>
      <div class="info-item">
        <span class="info-label">Mount Point</span>
        <span class="info-value">${partition.mountPoint || 'N/A'}</span>
      </div>
    </div>
  `;

  // Click handler for selection
  item.addEventListener('click', () => {
    selectPartition(disk, partition, item);
  });

  return item;
}

/**
 * Select a partition
 */
function selectPartition(disk, partition, element) {
  // Remove previous selection
  document.querySelectorAll('.partition-item').forEach(el => {
    el.classList.remove('selected');
  });

  // Add selection
  element.classList.add('selected');
  selectedPartition = partition;
  selectedDisk = disk;

  // Enable buttons
  deletePartBtn.disabled = false;
  resizePartBtn.disabled = false;
  mergePartBtn.disabled = false;

  showStatus(`Selected: ${partition.name || partition.id}`);
}

/**
 * Populate disk select dropdown
 */
function populateDiskSelect(disks) {
  const diskSelect = document.getElementById('diskSelect');
  diskSelect.innerHTML = '<option value="">-- Select Disk --</option>';

  disks.forEach(disk => {
    const option = document.createElement('option');
    option.value = disk.id;
    option.textContent = `${disk.name || disk.id} (${disk.size || 'Unknown'})`;
    diskSelect.appendChild(option);
  });
}

// ==================== CREATE PARTITION ====================
/**
 * Show create partition modal
 */
function showCreateModal() {
  createModal.classList.add('active');
}

/**
 * Hide create partition modal
 */
function hideCreateModal() {
  createModal.classList.remove('active');
  document.getElementById('diskSelect').value = '';
  document.getElementById('partSize').value = '';
  document.getElementById('fileSystem').value = 'NTFS';
}

/**
 * Confirm partition creation
 */
async function confirmCreatePartition() {
  const diskId = document.getElementById('diskSelect').value;
  const size = document.getElementById('partSize').value;
  const fileSystem = document.getElementById('fileSystem').value;

  if (!diskId || !size) {
    alert('Please fill in all required fields');
    return;
  }

  hideCreateModal();
  showProgress('Creating partition...');

  try {
    const result = await ipcRenderer.invoke('create-partition', diskId, size, fileSystem);

    if (result.success) {
      showStatus('✅ Partition created successfully');
      await loadDisks();
    } else {
      showError('Failed to create partition: ' + result.error);
    }
  } catch (error) {
    showError('Error creating partition: ' + error.message);
  } finally {
    hideProgress();
  }
}

// ==================== DELETE PARTITION ====================
/**
 * Delete selected partition
 */
async function deleteSelectedPartition() {
  if (!selectedPartition || !selectedDisk) {
    alert('Please select a partition first');
    return;
  }

  showProgress('Deleting partition...');

  try {
    const result = await ipcRenderer.invoke('delete-partition', selectedDisk.id, selectedPartition.id);

    if (result.success) {
      showStatus('✅ Partition deleted successfully');
      selectedPartition = null;
      selectedDisk = null;
      deletePartBtn.disabled = true;
      resizePartBtn.disabled = true;
      mergePartBtn.disabled = true;
      await loadDisks();
    } else {
      showError('Failed to delete partition: ' + result.error);
    }
  } catch (error) {
    showError('Error deleting partition: ' + error.message);
  } finally {
    hideProgress();
  }
}

// ==================== RESIZE PARTITION ====================
/**
 * Show resize partition modal
 */
function showResizeModal() {
  if (!selectedPartition || !selectedDisk) {
    alert('Please select a partition first');
    return;
  }

  document.getElementById('resizePartitionInfo').textContent = 
    `${selectedPartition.name || selectedPartition.id} - Current: ${selectedPartition.size || 'Unknown'}`;
  
  resizeModal.classList.add('active');
}

/**
 * Hide resize partition modal
 */
function hideResizeModal() {
  resizeModal.classList.remove('active');
  document.getElementById('newSize').value = '';
}

/**
 * Confirm partition resize
 */
async function confirmResizePartition() {
  const newSize = document.getElementById('newSize').value;

  if (!newSize) {
    alert('Please enter a new size');
    return;
  }

  hideResizeModal();
  showProgress('Resizing partition...');

  try {
    const result = await ipcRenderer.invoke('resize-partition', selectedDisk.id, selectedPartition.id, newSize);

    if (result.success) {
      showStatus('✅ Partition resized successfully');
      await loadDisks();
    } else {
      showError('Failed to resize partition: ' + result.error);
    }
  } catch (error) {
    showError('Error resizing partition: ' + error.message);
  } finally {
    hideProgress();
  }
}

// ==================== MERGE PARTITIONS ====================
/**
 * Merge partitions (simplified - needs two selected partitions)
 */
async function mergePartitions() {
  alert('Merge partitions feature requires selecting two partitions. This is a placeholder for the full implementation.');
}

// ==================== UI HELPERS ====================
/**
 * Show status message
 */
function showStatus(message, type = 'info') {
  statusMessage.textContent = message;
  statusMessage.style.color = type === 'warning' ? 'var(--accent-yellow)' : 'var(--text-primary)';
}

/**
 * Show error message
 */
function showError(message) {
  statusMessage.textContent = '❌ ' + message;
  statusMessage.style.color = 'var(--accent-red)';
}

/**
 * Show progress indicator
 */
function showProgress(message) {
  statusMessage.textContent = message;
  progressContainer.style.display = 'flex';
  
  let progress = 0;
  const interval = setInterval(() => {
    progress += 10;
    if (progress > 90) progress = 90;
    progressFill.style.width = progress + '%';
    progressText.textContent = progress + '%';
  }, 300);

  // Store interval for cleanup
  progressContainer.dataset.interval = interval;
}

/**
 * Hide progress indicator
 */
function hideProgress() {
  if (progressContainer.dataset.interval) {
    clearInterval(progressContainer.dataset.interval);
  }
  progressFill.style.width = '100%';
  progressText.textContent = '100%';
  
  setTimeout(() => {
    progressContainer.style.display = 'none';
    progressFill.style.width = '0%';
    progressText.textContent = '0%';
  }, 500);
}

// ==================== START APPLICATION ====================
// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', init);