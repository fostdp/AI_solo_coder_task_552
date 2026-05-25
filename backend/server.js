const express = require('express');
const cors = require('cors');
const path = require('path');
const {
  saveParams,
  getParams,
  getAllParams,
  saveSnapshot,
  getSnapshotsByParamId,
  getSnapshotSummary,
  extractFlowFeatures
} = require('./database');

const app = express();
const PORT = 8080;

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, '../frontend')));

app.get('/api/params', async (req, res) => {
  try {
    const params = await getAllParams();
    res.json(params);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/params/:id', async (req, res) => {
  try {
    const params = await getParams(req.params.id);
    if (params) {
      res.json(params);
    } else {
      res.status(404).json({ error: 'Parameters not found' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/params', async (req, res) => {
  try {
    const id = await saveParams(req.body);
    res.json({ id, ...req.body });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/snapshots/:paramId', async (req, res) => {
  try {
    const { limit = 100, offset = 0 } = req.query;
    const snapshots = await getSnapshotsByParamId(req.params.paramId);
    const paginated = snapshots.slice(parseInt(offset), parseInt(offset) + parseInt(limit));
    res.json({
      snapshots: paginated,
      total: snapshots.length,
      hasMore: parseInt(offset) + paginated.length < snapshots.length
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/snapshots/:paramId/summary', async (req, res) => {
  try {
    const summary = await getSnapshotSummary(req.params.paramId);
    res.json(summary);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/snapshots', async (req, res) => {
  try {
    const id = await saveSnapshot(req.body);
    res.json({ id, timestamp: req.body.timestamp });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/snapshots/batch', async (req, res) => {
  try {
    const { snapshots, sampleInterval = 10 } = req.body;
    const ids = [];
    
    for (let i = 0; i < snapshots.length; i += sampleInterval) {
      const snapshot = snapshots[i];
      const id = await saveSnapshot(snapshot);
      ids.push(id);
    }
    
    res.json({ 
      ids, 
      savedCount: ids.length,
      originalCount: snapshots.length,
      sampleInterval: sampleInterval
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/features/extract', async (req, res) => {
  try {
    const { particle_positions, velocity_field, simulation_state } = req.body;
    const features = extractFlowFeatures(particle_positions, velocity_field, simulation_state);
    res.json(features);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
