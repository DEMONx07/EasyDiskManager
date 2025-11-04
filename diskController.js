/**
 * EasyDisk Manager - Disk Controller
 * Handles system-level disk operations using platform-specific commands
 */

const { exec } = require('child_process');
const { promisify } = require('util');
const os = require('os');

const execAsync = promisify(exec);

/**
 * Determine the current platform
 */
const isWindows = os.platform() === 'win32';
const isLinux = os.platform() === 'linux';
const isMac = os.platform() === 'darwin';

/**
 * Execute a system command safely
 * @param {string} command - Command to execute
 * @returns {Promise<string>} - Command output
 */
async function executeCommand(command) {
  try {
    const { stdout, stderr } = await execAsync(command, {
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024 // 10MB buffer
    });

    if (stderr && !stderr.includes('WARNING')) {
      console.error('Command stderr:', stderr);
    }

    return stdout;
  } catch (error) {
    console.error('Command execution failed:', error);
    throw new Error(`Command failed: ${error.message}`);
  }
}

/**
 * Check if running with admin/root privileges
 * @returns {Promise<boolean>}
 */
async function checkAdminPrivileges() {
  try {
    if (isWindows) {
      // Try to run a command that requires admin privileges
      await executeCommand('net session >nul 2>&1');
      return true;
    } else {
      // Check if running as root
      const { stdout } = await execAsync('id -u');
      return stdout.trim() === '0';
    }
  } catch (error) {
    return false;
  }
}

/**
 * Get all disks and their partitions
 * @returns {Promise<Array>} - Array of disk objects
 */
async function getDisks() {
  if (isWindows) {
    return getDisksWindows();
  } else if (isLinux) {
    return getDisksLinux();
  } else {
    throw new Error('Unsupported platform: ' + os.platform());
  }
}

/**
 * Get disks on Windows using WMIC and diskpart
 * @returns {Promise<Array>}
 */
async function getDisksWindows() {
  try {
    const disks = [];

    // Get physical disks using WMIC
    const diskOutput = await executeCommand('wmic diskdrive get DeviceID,Size,Model /format:csv');
    const diskLines = diskOutput.split('\n').filter(line => line.trim() && !line.startsWith('Node'));

    for (const line of diskLines) {
      const parts = line.split(',').map(p => p.trim());
      if (parts.length < 4) continue;

      const deviceId = parts[1];
      const model = parts[2];
      const sizeBytes = parseInt(parts[3]);
      const sizeGB = (sizeBytes / (1024 ** 3)).toFixed(2);

      const disk = {
        id: deviceId,
        name: model || deviceId,
        size: `${sizeGB} GB`,
        type: 'Physical',
        partitions: []
      };

      // Get partitions for this disk
      const partitions = await getPartitionsWindows(deviceId);
      disk.partitions = partitions;

      disks.push(disk);
    }

    // Also get logical volumes
    const volumeOutput = await executeCommand('wmic logicaldisk get DeviceID,Size,FreeSpace,FileSystem,VolumeName /format:csv');
    const volumeLines = volumeOutput.split('\n').filter(line => line.trim() && !line.startsWith('Node'));

    // Create a logical disk entry
    const logicalDisk = {
      id: 'LOGICAL',
      name: 'Logical Drives',
      size: 'Multiple',
      type: 'Logical',
      partitions: []
    };

    for (const line of volumeLines) {
      const parts = line.split(',').map(p => p.trim());
      if (parts.length < 6) continue;

      const deviceId = parts[1];
      const freeSpace = parseInt(parts[2]) || 0;
      const fileSystem = parts[3];
      const totalSize = parseInt(parts[4]) || 0;
      const volumeName = parts[5];

      if (!deviceId || deviceId === 'DeviceID') continue;

      const usedSpace = totalSize - freeSpace;
      const sizeGB = (totalSize / (1024 ** 3)).toFixed(2);
      const usedGB = (usedSpace / (1024 ** 3)).toFixed(2);

      logicalDisk.partitions.push({
        id: deviceId,
        name: volumeName || deviceId,
        size: `${sizeGB} GB`,
        used: `${usedGB} GB`,
        fileSystem: fileSystem || 'Unknown',
        type: 'Primary',
        mountPoint: deviceId
      });
    }

    if (logicalDisk.partitions.length > 0) {
      disks.push(logicalDisk);
    }

    return disks;
  } catch (error) {
    console.error('Error getting Windows disks:', error);
    throw error;
  }
}

/**
 * Get partitions for a specific Windows disk
 * @param {string} diskId - Disk device ID
 * @returns {Promise<Array>}
 */
async function getPartitionsWindows(diskId) {
  try {
    // This is a simplified version - real implementation would use diskpart scripting
    return [];
  } catch (error) {
    console.error('Error getting partitions:', error);
    return [];
  }
}

/**
 * Get disks on Linux using lsblk
 * @returns {Promise<Array>}
 */
async function getDisksLinux() {
  try {
    const output = await executeCommand('lsblk -J -b -o NAME,SIZE,TYPE,FSTYPE,MOUNTPOINT,LABEL');
    const data = JSON.parse(output);

    const disks = [];

    if (data.blockdevices) {
      for (const device of data.blockdevices) {
        if (device.type === 'disk') {
          const sizeGB = (device.size / (1024 ** 3)).toFixed(2);

          const disk = {
            id: `/dev/${device.name}`,
            name: device.label || device.name,
            size: `${sizeGB} GB`,
            type: 'Physical',
            partitions: []
          };

          // Process partitions
          if (device.children) {
            for (const partition of device.children) {
              const partSizeGB = (partition.size / (1024 ** 3)).toFixed(2);
              
              // Get used space if mounted
              let usedSpace = 'N/A';
              if (partition.mountpoint) {
                try {
                  const dfOutput = await executeCommand(`df -B1 ${partition.mountpoint} | tail -1`);
                  const dfParts = dfOutput.trim().split(/\s+/);
                  if (dfParts.length >= 3) {
                    const used = parseInt(dfParts[2]);
                    usedSpace = `${(used / (1024 ** 3)).toFixed(2)} GB`;
                  }
                } catch (err) {
                  console.error('Error getting used space:', err);
                }
              }

              disk.partitions.push({
                id: `/dev/${partition.name}`,
                name: partition.label || partition.name,
                size: `${partSizeGB} GB`,
                used: usedSpace,
                fileSystem: partition.fstype || 'Unknown',
                type: partition.type === 'part' ? 'Primary' : partition.type,
                mountPoint: partition.mountpoint || 'Not mounted'
              });
            }
          }

          disks.push(disk);
        }
      }
    }

    return disks;
  } catch (error) {
    console.error('Error getting Linux disks:', error);
    throw error;
  }
}

/**
 * Create a new partition
 * @param {string} diskId - Disk identifier
 * @param {number} size - Size in GB
 * @param {string} fileSystem - File system type
 * @returns {Promise<Object>}
 */
async function createPartition(diskId, size, fileSystem) {
  try {
    if (isWindows) {
      return createPartitionWindows(diskId, size, fileSystem);
    } else if (isLinux) {
      return createPartitionLinux(diskId, size, fileSystem);
    } else {
      throw new Error('Unsupported platform');
    }
  } catch (error) {
    console.error('Error creating partition:', error);
    throw error;
  }
}

/**
 * Create partition on Windows
 * @param {string} diskId - Disk identifier
 * @param {number} size - Size in GB
 * @param {string} fileSystem - File system type
 * @returns {Promise<Object>}
 */
async function createPartitionWindows(diskId, size, fileSystem) {
  // Note: This requires running diskpart with a script file
  // Simplified implementation for demonstration
  
  const sizeMB = size * 1024;
  
  const diskpartScript = `
    select disk ${diskId.replace(/[^0-9]/g, '')}
    create partition primary size=${sizeMB}
    format fs=${fileSystem.toLowerCase()} quick
    assign
  `;

  // In production, write this to a temp file and execute:
  // diskpart /s scriptfile.txt
  
  throw new Error('Create partition: This operation requires writing a diskpart script. Feature not fully implemented in demo.');
}

/**
 * Create partition on Linux
 * @param {string} diskId - Disk identifier
 * @param {number} size - Size in GB
 * @param {string} fileSystem - File system type
 * @returns {Promise<Object>}
 */
async function createPartitionLinux(diskId, size, fileSystem) {
  // Use parted to create partition
  const command = `parted ${diskId} mkpart primary ${fileSystem} 0% ${size}GB`;
  
  await executeCommand(command);
  
  return { message: 'Partition created successfully' };
}

/**
 * Delete a partition
 * @param {string} diskId - Disk identifier
 * @param {string} partitionId - Partition identifier
 * @returns {Promise<Object>}
 */
async function deletePartition(diskId, partitionId) {
  try {
    if (isWindows) {
      return deletePartitionWindows(diskId, partitionId);
    } else if (isLinux) {
      return deletePartitionLinux(diskId, partitionId);
    } else {
      throw new Error('Unsupported platform');
    }
  } catch (error) {
    console.error('Error deleting partition:', error);
    throw error;
  }
}

/**
 * Delete partition on Windows
 */
async function deletePartitionWindows(diskId, partitionId) {
  // Use diskpart to delete partition
  throw new Error('Delete partition: Feature not fully implemented in demo. Requires diskpart scripting.');
}

/**
 * Delete partition on Linux
 */
async function deletePartitionLinux(diskId, partitionId) {
  // Extract partition number from partitionId (e.g., /dev/sda1 -> 1)
  const partNum = partitionId.replace(/[^0-9]/g, '');
  const command = `parted ${diskId} rm ${partNum}`;
  
  await executeCommand(command);
  
  return { message: 'Partition deleted successfully' };
}

/**
 * Resize a partition
 * @param {string} diskId - Disk identifier
 * @param {string} partitionId - Partition identifier
 * @param {number} newSize - New size in GB
 * @returns {Promise<Object>}
 */
async function resizePartition(diskId, partitionId, newSize) {
  try {
    if (isWindows) {
      return resizePartitionWindows(diskId, partitionId, newSize);
    } else if (isLinux) {
      return resizePartitionLinux(diskId, partitionId, newSize);
    } else {
      throw new Error('Unsupported platform');
    }
  } catch (error) {
    console.error('Error resizing partition:', error);
    throw error;
  }
}

/**
 * Resize partition on Windows
 */
async function resizePartitionWindows(diskId, partitionId, newSize) {
  throw new Error('Resize partition: Feature not fully implemented in demo. Requires diskpart scripting.');
}

/**
 * Resize partition on Linux
 */
async function resizePartitionLinux(diskId, partitionId, newSize) {
  const partNum = partitionId.replace(/[^0-9]/g, '');
  const command = `parted ${diskId} resizepart ${partNum} ${newSize}GB`;
  
  await executeCommand(command);
  
  return { message: 'Partition resized successfully' };
}

/**
 * Merge two partitions
 * @param {string} diskId - Disk identifier
 * @param {string} partition1 - First partition
 * @param {string} partition2 - Second partition
 * @returns {Promise<Object>}
 */
async function mergePartitions(diskId, partition1, partition2) {
  throw new Error('Merge partitions: Feature requires deleting one partition and expanding the other. Not fully implemented in demo.');
}

/**
 * Format a partition
 * @param {string} diskId - Disk identifier
 * @param {string} partitionId - Partition identifier
 * @param {string} fileSystem - File system type
 * @returns {Promise<Object>}
 */
async function formatPartition(diskId, partitionId, fileSystem) {
  try {
    if (isWindows) {
      const drive = partitionId.replace(':', '');
      const command = `format ${drive}: /FS:${fileSystem} /Q /Y`;
      await executeCommand(command);
    } else if (isLinux) {
      let mkfsCommand;
      switch (fileSystem.toLowerCase()) {
        case 'ext4':
          mkfsCommand = `mkfs.ext4 ${partitionId}`;
          break;
        case 'ntfs':
          mkfsCommand = `mkfs.ntfs ${partitionId}`;
          break;
        case 'fat32':
          mkfsCommand = `mkfs.vfat ${partitionId}`;
          break;
        default:
          throw new Error('Unsupported file system: ' + fileSystem);
      }
      await executeCommand(mkfsCommand);
    }
    
    return { message: 'Partition formatted successfully' };
  } catch (error) {
    console.error('Error formatting partition:', error);
    throw error;
  }
}

// Export all functions
module.exports = {
  checkAdminPrivileges,
  getDisks,
  createPartition,
  deletePartition,
  resizePartition,
  mergePartitions,
  formatPartition
};