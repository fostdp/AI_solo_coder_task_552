const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, 'stomach_simulation.db');
const db = new sqlite3.Database(dbPath);

function migrateDatabase() {
  db.serialize(() => {
    db.get("PRAGMA table_info(flow_snapshots)", (err, row) => {
      if (err) {
        console.error('获取表结构失败:', err);
        return;
      }
      
      if (!row) {
        console.log('创建新的数据库表...');
        createTables();
      } else {
        db.all("PRAGMA table_info(flow_snapshots)", (err, columns) => {
          if (err) {
            console.error('获取列信息失败:', err);
            return;
          }
          
          const hasMixingIndex = columns.some(c => c.name === 'mixing_index');
          if (!hasMixingIndex) {
            console.log('迁移数据库表结构...');
            db.run("DROP TABLE IF EXISTS flow_snapshots", (err) => {
              if (err) console.error('删除旧表失败:', err);
              else createTables();
            });
          }
        });
      }
    });
  });
}

function createTables() {
  db.run(`CREATE TABLE IF NOT EXISTS physiological_params (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    frequency REAL NOT NULL,
    amplitude REAL NOT NULL,
    contraction_strength REAL NOT NULL,
    emptying_rate REAL NOT NULL,
    viscosity REAL NOT NULL DEFAULT 50,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  db.run(`CREATE TABLE IF NOT EXISTS flow_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    param_id INTEGER,
    timestamp REAL NOT NULL,
    mixing_index REAL NOT NULL DEFAULT 0,
    emptying_rate REAL NOT NULL DEFAULT 0,
    emptying_amount REAL NOT NULL DEFAULT 0,
    pylorus_open_factor REAL NOT NULL DEFAULT 0,
    avg_velocity REAL NOT NULL DEFAULT 0,
    max_velocity REAL NOT NULL DEFAULT 0,
    chyme_spread REAL NOT NULL DEFAULT 0,
    active_wave_count INTEGER NOT NULL DEFAULT 0,
    chyme_amount REAL NOT NULL DEFAULT 100,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (param_id) REFERENCES physiological_params(id)
  )`, (err) => {
    if (err) console.error('创建表失败:', err);
    else console.log('数据库表创建成功');
  });
}

migrateDatabase();

function calculateMixingIndex(particlePositions) {
  if (!particlePositions || particlePositions.length < 2) return 0;
  
  const foodParticles = particlePositions.filter(p => p.type === 'food');
  const liquidParticles = particlePositions.filter(p => p.type === 'liquid');
  
  if (foodParticles.length === 0 || liquidParticles.length === 0) return 50;
  
  let foodCenterX = 0, foodCenterY = 0;
  foodParticles.forEach(p => {
    foodCenterX += p.x;
    foodCenterY += p.y;
  });
  foodCenterX /= foodParticles.length;
  foodCenterY /= foodParticles.length;
  
  let liquidCenterX = 0, liquidCenterY = 0;
  liquidParticles.forEach(p => {
    liquidCenterX += p.x;
    liquidCenterY += p.y;
  });
  liquidCenterX /= liquidParticles.length;
  liquidCenterY /= liquidParticles.length;
  
  const separationDistance = Math.sqrt(
    (foodCenterX - liquidCenterX) ** 2 + 
    (foodCenterY - liquidCenterY) ** 2
  );
  
  let foodSpread = 0;
  foodParticles.forEach(p => {
    foodSpread += Math.sqrt((p.x - foodCenterX) ** 2 + (p.y - foodCenterY) ** 2);
  });
  foodSpread /= foodParticles.length;
  
  let liquidSpread = 0;
  liquidParticles.forEach(p => {
    liquidSpread += Math.sqrt((p.x - liquidCenterX) ** 2 + (p.y - liquidCenterY) ** 2);
  });
  liquidSpread /= liquidParticles.length;
  
  const avgSpread = (foodSpread + liquidSpread) / 2;
  const separationFactor = Math.max(0, 1 - separationDistance / 100);
  const spreadFactor = Math.min(1, avgSpread / 60);
  
  return Math.min(100, Math.max(0, (separationFactor * 0.6 + spreadFactor * 0.4) * 100));
}

function extractFlowFeatures(particlePositions, velocityField, simulationState) {
  const mixingIndex = calculateMixingIndex(particlePositions);
  
  let avgVelocity = 0;
  let maxVelocity = 0;
  if (velocityField && velocityField.length > 0) {
    velocityField.forEach(point => {
      const vel = Math.sqrt(point.vx ** 2 + point.vy ** 2);
      avgVelocity += vel;
      maxVelocity = Math.max(maxVelocity, vel);
    });
    avgVelocity /= velocityField.length;
  }
  
  let chymeSpread = 0;
  if (particlePositions && particlePositions.length > 0) {
    let centerX = 0, centerY = 0;
    particlePositions.forEach(p => {
      centerX += p.x;
      centerY += p.y;
    });
    centerX /= particlePositions.length;
    centerY /= particlePositions.length;
    
    particlePositions.forEach(p => {
      chymeSpread += Math.sqrt((p.x - centerX) ** 2 + (p.y - centerY) ** 2);
    });
    chymeSpread /= particlePositions.length;
  }
  
  return {
    mixing_index: mixingIndex,
    emptying_rate: simulationState?.emptyingRate || 0,
    emptying_amount: simulationState?.emptiedAmount || 0,
    pylorus_open_factor: simulationState?.pylorusOpenFactor || 0,
    avg_velocity: avgVelocity,
    max_velocity: maxVelocity,
    chyme_spread: chymeSpread,
    active_wave_count: simulationState?.waveCount || 0,
    chyme_amount: simulationState?.chymeAmount || 100
  };
}

function saveParams(params) {
  return new Promise((resolve, reject) => {
    const { name, frequency, amplitude, contraction_strength, emptying_rate, viscosity = 50 } = params;
    db.run(
      `INSERT INTO physiological_params (name, frequency, amplitude, contraction_strength, emptying_rate, viscosity)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [name, frequency, amplitude, contraction_strength, emptying_rate, viscosity],
      function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      }
    );
  });
}

function getParams(id) {
  return new Promise((resolve, reject) => {
    db.get(`SELECT * FROM physiological_params WHERE id = ?`, [id], (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function getAllParams() {
  return new Promise((resolve, reject) => {
    db.all(`SELECT * FROM physiological_params ORDER BY created_at DESC`, [], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function saveSnapshot(snapshot) {
  return new Promise((resolve, reject) => {
    const { param_id, timestamp, particle_positions, velocity_field, simulation_state } = snapshot;
    
    const features = extractFlowFeatures(particle_positions, velocity_field, simulation_state);
    
    db.run(
      `INSERT INTO flow_snapshots (
        param_id, timestamp, 
        mixing_index, emptying_rate, emptying_amount,
        pylorus_open_factor, avg_velocity, max_velocity,
        chyme_spread, active_wave_count, chyme_amount
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        param_id, timestamp,
        features.mixing_index, features.emptying_rate, features.emptying_amount,
        features.pylorus_open_factor, features.avg_velocity, features.max_velocity,
        features.chyme_spread, features.active_wave_count, features.chyme_amount
      ],
      function(err) {
        if (err) reject(err);
        else resolve(this.lastID);
      }
    );
  });
}

function getSnapshotsByParamId(paramId) {
  return new Promise((resolve, reject) => {
    db.all(`SELECT * FROM flow_snapshots WHERE param_id = ? ORDER BY timestamp`, [paramId], (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function getSnapshotSummary(paramId) {
  return new Promise((resolve, reject) => {
    db.get(`
      SELECT 
        COUNT(*) as snapshot_count,
        MIN(timestamp) as start_time,
        MAX(timestamp) as end_time,
        AVG(mixing_index) as avg_mixing_index,
        MAX(mixing_index) as max_mixing_index,
        MAX(emptying_amount) as final_emptying,
        AVG(pylorus_open_factor) as avg_pylorus_open,
        MAX(pylorus_open_factor) as max_pylorus_open,
        AVG(avg_velocity) as avg_flow_velocity,
        MAX(active_wave_count) as max_wave_count
      FROM flow_snapshots WHERE param_id = ?`,
      [paramId], (err, row) => {
        if (err) reject(err);
        else resolve(row);
      }
    );
  });
}

module.exports = {
  saveParams,
  getParams,
  getAllParams,
  saveSnapshot,
  getSnapshotsByParamId,
  getSnapshotSummary,
  extractFlowFeatures,
  calculateMixingIndex
};
