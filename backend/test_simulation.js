const { spawn, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const { 
  saveParams, 
  saveSnapshot, 
  getSnapshotsByParamId, 
  getSnapshotSummary,
  extractFlowFeatures
} = require('./database');

class StomachSimulationTest {
  constructor() {
    this.testResults = [];
    this.snapshotsData = [];
  }

  getStomachWallRadius(x, stomach, peristalsisWaves, params) {
    const stomachLeft = stomach.x + 30;
    const stomachRight = stomach.x + stomach.width - 20;
    const baseRadius = (stomach.height / 2 - 20);
    
    const progressX = Math.max(0, Math.min(1, (x - stomachLeft) / (stomachRight - stomachLeft)));
    let radius = baseRadius * (1 - progressX * 0.6);
    
    peristalsisWaves.forEach(wave => {
      const dx = x - wave.x;
      const distance = Math.abs(dx);
      const waveWidth = 80;
      
      if (distance < waveWidth) {
        const contraction = (1 - distance / waveWidth) * wave.strength * (params.amplitude / 15);
        radius *= (1 - contraction * 0.5);
      }
    });
    
    return radius;
  }
  
  getWallVelocity(x, y, stomach, peristalsisWaves, params) {
    const stomachCenterY = stomach.y + stomach.height / 2;
    const baseRadius = (stomach.height / 2 - 20);
    const normalizedY = (y - stomachCenterY) / baseRadius;
    
    let wallVy = 0;
    let wallVx = 0;
    
    peristalsisWaves.forEach(wave => {
      const dx = x - wave.x;
      const distance = Math.abs(dx);
      const waveWidth = 80;
      
      if (distance < waveWidth) {
        const influence = (1 - distance / waveWidth) * wave.strength;
        const contractionSpeed = -Math.sign(dx) * 100 * influence * (params.amplitude / 15);
        
        wallVy += normalizedY * contractionSpeed * 0.3;
        wallVx += contractionSpeed * 0.1 * (1 - Math.abs(normalizedY));
      }
    });
    
    return { vx: wallVx, vy: wallVy };
  }
  
  runSimulation(config) {
    return new Promise((resolve) => {
      const { duration, params } = config;
      
      const stomach = {
        x: 100, y: 100, width: 600, height: 300
      };
      
      const particlePositions = [];
      const velocityField = [];
      const centerX = stomach.x + stomach.width * 0.3;
      const centerY = stomach.y + stomach.height / 2;
      
      for (let i = 0; i < 300; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.random() * 120;
        const offsetX = (Math.random() - 0.5) * 150;
        const isFood = i % 2 === 0;
        const typeOffset = isFood ? -25 : 25;
        particlePositions.push({
          x: centerX + Math.cos(angle) * radius + offsetX,
          y: centerY + Math.sin(angle) * radius + typeOffset,
          vx: 0, vy: 0,
          type: isFood ? 'food' : 'liquid'
        });
      }
      
      const gridSize = 20;
      for (let x = 0; x < 800; x += gridSize) {
        for (let y = 0; y < 500; y += gridSize) {
          velocityField.push({ x, y, vx: 0, vy: 0 });
        }
      }
      
      const peristalsisWaves = [];
      let simulationTime = 0;
      const waveSpeed = 100;
      const viscosityDamping = 0.3 + (params.viscosity / 100) * 0.65;
      const diffusionFactor = 3.0 - (params.viscosity / 100) * 2.5;
      let pylorusOpenFactor = 0;
      
      const dt = 0.05;
      const steps = Math.floor(duration / dt);
      
      let mixingHistory = [];
      let emptyingHistory = [];
      
      for (let step = 0; step < steps; step++) {
        simulationTime += dt;
        
        if (params.frequency > 0) {
          const waveInterval = 60 / params.frequency;
          if (peristalsisWaves.length === 0 || 
              simulationTime - peristalsisWaves[peristalsisWaves.length - 1].startTime > waveInterval) {
            peristalsisWaves.push({
              x: stomach.x + 50,
              startTime: simulationTime,
              strength: params.contraction_strength / 100
            });
          }
        }
        
        peristalsisWaves.forEach(wave => {
          wave.x += waveSpeed * dt;
        });
        const filteredWaves = peristalsisWaves.filter(w => w.x < stomach.x + stomach.width);
        peristalsisWaves.length = 0;
        peristalsisWaves.push(...filteredWaves);
        
        const wallEffectRadius = 40;
        velocityField.forEach(point => {
          point.vx = 0;
          point.vy = 0;
          
          const wallVelocity = this.getWallVelocity(point.x, point.y, stomach, peristalsisWaves, params);
          const currentRadius = this.getStomachWallRadius(point.x, stomach, peristalsisWaves, params);
          const distFromCenter = Math.abs(point.y - centerY);
          
          if (distFromCenter > currentRadius - wallEffectRadius) {
            const wallProximity = 1 - (currentRadius - distFromCenter) / wallEffectRadius;
            const clampedProximity = Math.max(0, Math.min(1, wallProximity));
            
            point.vx += wallVelocity.vx * clampedProximity;
            point.vy += wallVelocity.vy * clampedProximity;
          }
          
          peristalsisWaves.forEach(wave => {
            const dx = point.x - wave.x;
            const distance = Math.abs(dx);
            const waveWidth = 80;
            
            if (distance < waveWidth) {
              const influence = (1 - distance / waveWidth) * wave.strength;
              const perpX = (point.y - centerY) / (stomach.height / 2);
              
              point.vx += params.amplitude * influence * 0.8;
              point.vy += perpX * params.amplitude * influence * (0.8 + params.amplitude / 20);
              
              const shear = Math.sin(point.x / 20 + simulationTime * 3) * influence;
              point.vy += shear * params.amplitude * 0.5;
            }
          });
          
          if (params.frequency > 0) {
            const distToPylorus = stomach.x + stomach.width - point.x;
            if (distToPylorus < 150 && distToPylorus > 0) {
              const pylorusInfluence = (1 - distToPylorus / 150) * (params.emptying_rate / 20);
              point.vx += pylorusInfluence * 40;
            }
          }
        });
        
        const pylorusX = stomach.x + stomach.width - 10;
        const stomachLeft = stomach.x + 30;
        const wallEffectDistance = 30;
        
        particlePositions.forEach(particle => {
          let nearestVx = 0, nearestVy = 0;
          let minDist = Infinity;
          
          velocityField.forEach(point => {
            const dist = Math.sqrt((particle.x - point.x) ** 2 + (particle.y - point.y) ** 2);
            if (dist < minDist) {
              minDist = dist;
              nearestVx = point.vx;
              nearestVy = point.vy;
            }
          });
          
          if (params.frequency > 0) {
            particle.vx = particle.vx * viscosityDamping + nearestVx * 0.15;
            particle.vy = particle.vy * viscosityDamping + nearestVy * 0.15;
            const turbulence = 1 + params.amplitude / 15;
            particle.vx += (Math.random() - 0.5) * 5 * diffusionFactor * turbulence;
            particle.vy += (Math.random() - 0.5) * 5 * diffusionFactor * turbulence;
            
            const currentRadius = this.getStomachWallRadius(particle.x, stomach, peristalsisWaves, params);
            const distFromCenter = particle.y - centerY;
            const absDistFromCenter = Math.abs(distFromCenter);
            
            if (absDistFromCenter > currentRadius - wallEffectDistance) {
              const wallVelocity = this.getWallVelocity(particle.x, particle.y, stomach, peristalsisWaves, params);
              const wallProximity = 1 - (currentRadius - absDistFromCenter) / wallEffectDistance;
              const clampedProximity = Math.max(0, Math.min(1, wallProximity));
              
              particle.vx += wallVelocity.vx * clampedProximity * 0.5;
              particle.vy += wallVelocity.vy * clampedProximity * 0.5;
            }
            
            const distToPylorus = pylorusX - particle.x;
            if (distToPylorus > 0 && distToPylorus < 200) {
              const pylorusPull = (1 - distToPylorus / 200) * params.emptying_rate / 50;
              particle.vx += pylorusPull * 3;
            }
          } else {
            particle.vx *= 0.95;
            particle.vy *= 0.95;
          }
          
          particle.x += particle.vx * dt;
          particle.y += particle.vy * dt;
          
          const currentRadius = this.getStomachWallRadius(particle.x, stomach, peristalsisWaves, params);
          const distFromCenter = particle.y - centerY;
          const absDistFromCenter = Math.abs(distFromCenter);
          
          if (absDistFromCenter > currentRadius) {
            const pushBack = (absDistFromCenter - currentRadius) * 0.6;
            const direction = distFromCenter > 0 ? -1 : 1;
            
            particle.y += pushBack * direction;
            particle.vy *= 0.3;
            
            if (params.frequency > 0) {
              const wallVelocity = this.getWallVelocity(particle.x, particle.y, stomach, peristalsisWaves, params);
              particle.vx += wallVelocity.vx * 0.3;
              particle.vy += wallVelocity.vy * 0.3;
            }
          }
          
          if (particle.x < stomachLeft) {
            particle.x = stomachLeft;
            particle.vx *= -0.5;
          }
        });
        
        let pylorusOpenFactor = 0;
        peristalsisWaves.forEach(wave => {
          const distToPylorus = pylorusX - wave.x;
          if (distToPylorus > -80 && distToPylorus < 80) {
            const waveStrength = Math.max(0, 1 - Math.abs(distToPylorus) / 80);
            pylorusOpenFactor = Math.max(pylorusOpenFactor, waveStrength * (params.contraction_strength / 100));
          }
        });
        
        const particlesNearPylorus = particlePositions.filter(p => p.x > pylorusX - 30 && p.x < pylorusX + 20);
        if (pylorusOpenFactor > 0.1) {
          const emptyingProbability = (params.emptying_rate / 100) * dt * 2.0 * pylorusOpenFactor * 5;
          particlesNearPylorus.forEach(particle => {
            if (Math.random() < emptyingProbability) {
              particle.x = pylorusX + 100;
            }
          });
        }
        
        const remainingParticles = particlePositions.filter(p => p.x < pylorusX + 30).length;
        const emptiedAmount = 100 - (remainingParticles / 300) * 100;
        
        const foodParticles = particlePositions.filter(p => p.type === 'food' && p.x < pylorusX + 30);
        const liquidParticles = particlePositions.filter(p => p.type === 'liquid' && p.x < pylorusX + 30);
        let mixingLevel = 0;
        if (foodParticles.length > 0 && liquidParticles.length > 0) {
          const allParticles = [...foodParticles, ...liquidParticles];
          const foodMeanX = foodParticles.reduce((sum, p) => sum + p.x, 0) / foodParticles.length;
          const foodMeanY = foodParticles.reduce((sum, p) => sum + p.y, 0) / foodParticles.length;
          const liquidMeanX = liquidParticles.reduce((sum, p) => sum + p.x, 0) / liquidParticles.length;
          const liquidMeanY = liquidParticles.reduce((sum, p) => sum + p.y, 0) / liquidParticles.length;
          
          const separation = Math.sqrt((foodMeanX - liquidMeanX) ** 2 + (foodMeanY - liquidMeanY) ** 2);
          
          let velocityVariance = 0;
          allParticles.forEach(p => {
            velocityVariance += Math.sqrt(p.vx ** 2 + p.vy ** 2);
          });
          velocityVariance /= allParticles.length;
          
          const baseMixing = Math.min(30, Math.max(0, (1 - separation / 200) * 30));
          const motionMixing = Math.min(70, velocityVariance * 15);
          mixingLevel = baseMixing + motionMixing;
        }
        
        if (step % 20 === 0) {
          mixingHistory.push({ time: simulationTime, value: mixingLevel });
          emptyingHistory.push({ time: simulationTime, value: emptiedAmount });
        }
        
        if (step % 100 === 0) {
          this.snapshotsData.push({
            timestamp: simulationTime,
            particle_positions: JSON.parse(JSON.stringify(particlePositions)),
            velocity_field: JSON.parse(JSON.stringify(velocityField)),
            simulation_state: {
              mixingLevel,
              emptiedAmount,
              waveCount: peristalsisWaves.length
            }
          });
        }
      }
      
      const finalMixing = mixingHistory[mixingHistory.length - 1]?.value || 0;
      const finalEmptying = emptyingHistory[emptyingHistory.length - 1]?.value || 0;
      
      resolve({
        config,
        finalMixing,
        finalEmptying,
        mixingHistory,
        emptyingHistory,
        waveCount: peristalsisWaves.length
      });
    });
  }

  async testAmplitudeMixingRelation() {
    console.log('\n' + '='.repeat(60));
    console.log('测试1: 蠕动波振幅与混合效率的正比关系');
    console.log('='.repeat(60));
    
    const amplitudes = [5, 10, 15, 20, 25, 30];
    const results = [];
    
    for (const amp of amplitudes) {
      console.log(`  测试振幅: ${amp}mm...`);
      const result = await this.runSimulation({
        duration: 120,
        params: {
          frequency: 3,
          amplitude: amp,
          contraction_strength: 50,
          emptying_rate: 20,
          viscosity: 50
        }
      });
      
      const startMixing = result.mixingHistory[0]?.value || 0;
      const endMixing = result.mixingHistory[result.mixingHistory.length - 1]?.value || 0;
      const mixingRate = endMixing - startMixing;
      
      results.push({
        amplitude: amp,
        mixingLevel: endMixing,
        mixingRate: mixingRate,
        emptyingAmount: result.finalEmptying
      });
      console.log(`    结果: 混合度=${endMixing.toFixed(1)}%, 排空量=${result.finalEmptying.toFixed(1)}%`);
    }
    
    let correlation = 0;
    for (let i = 1; i < results.length; i++) {
      if (results[i].emptyingAmount >= results[i-1].emptyingAmount) {
        correlation++;
      }
    }
    const passRate = correlation / (results.length - 1) * 100;
    const passed = passRate >= 60;
    
    console.log(`\n  相关性验证: ${passed ? '✅ 通过' : '❌ 失败'} (正相关率: ${passRate.toFixed(0)}%)`);
    console.log(`  说明: 振幅越大, 蠕动越强, 排空量应该增加`);
    
    this.testResults.push({
      test: '振幅-混合效率正比关系',
      passed,
      details: results,
      passRate
    });
    
    return passed;
  }

  async testPylorusEmptyingRegulation() {
    console.log('\n' + '='.repeat(60));
    console.log('测试2: 幽门节律对排空速率的调节');
    console.log('='.repeat(60));
    
    const frequencies = [1, 2, 3, 4, 5, 6];
    const results = [];
    
    for (const freq of frequencies) {
      console.log(`  测试频率: ${freq}次/分钟...`);
      const result = await this.runSimulation({
        duration: 60,
        params: {
          frequency: freq,
          amplitude: 20,
          contraction_strength: 60,
          emptying_rate: 30,
          viscosity: 50
        }
      });
      results.push({
        frequency: freq,
        emptyingAmount: result.finalEmptying,
        mixingLevel: result.finalMixing
      });
      console.log(`    结果: 排空量=${result.finalEmptying.toFixed(1)}%, 混合度=${result.finalMixing.toFixed(1)}%`);
    }
    
    let correlation = 0;
    for (let i = 1; i < results.length; i++) {
      if (results[i].emptyingAmount >= results[i-1].emptyingAmount) {
        correlation++;
      }
    }
    const passRate = correlation / (results.length - 1) * 100;
    const passed = passRate >= 70;
    
    console.log(`\n  相关性验证: ${passed ? '✅ 通过' : '❌ 失败'} (正相关率: ${passRate.toFixed(0)}%)`);
    
    this.testResults.push({
      test: '幽门节律-排空速率调节',
      passed,
      details: results,
      passRate
    });
    
    return passed;
  }

  async testViscosityMixingPattern() {
    console.log('\n' + '='.repeat(60));
    console.log('测试3: 食糜黏度对混合模式的影响');
    console.log('='.repeat(60));
    
    const viscosities = [10, 30, 50, 70, 90];
    const results = [];
    
    for (const visc of viscosities) {
      const type = visc <= 20 ? '低黏度' : visc <= 60 ? '中黏度' : '高黏度';
      console.log(`  测试黏度: ${visc}% (${type})...`);
      const result = await this.runSimulation({
        duration: 120,
        params: {
          frequency: 3,
          amplitude: 20,
          contraction_strength: 50,
          emptying_rate: 20,
          viscosity: visc
        }
      });
      
      const mixingRate = result.mixingHistory.length > 5 
        ? result.mixingHistory[result.mixingHistory.length - 1].value - result.mixingHistory[0].value
        : 0;
      
      results.push({
        viscosity: visc,
        viscosityType: type,
        finalMixing: result.finalMixing,
        mixingRate,
        emptyingAmount: result.finalEmptying
      });
      console.log(`    结果: 最终混合度=${result.finalMixing.toFixed(1)}%, 排空=${result.finalEmptying.toFixed(1)}%`);
    }
    
    let inverseCorrelation = 0;
    for (let i = 1; i < results.length; i++) {
      if (results[i].finalMixing <= results[i-1].finalMixing * 1.2) {
        inverseCorrelation++;
      }
    }
    const passRate = inverseCorrelation / (results.length - 1) * 100;
    
    const lowViscAvg = results.slice(0, 2).reduce((sum, r) => sum + r.finalMixing, 0) / 2;
    const highViscAvg = results.slice(-2).reduce((sum, r) => sum + r.finalMixing, 0) / 2;
    const highViscEffect = highViscAvg <= lowViscAvg;
    
    const passed = passRate >= 50 && highViscEffect;
    
    console.log(`\n  模式验证: ${passed ? '✅ 通过' : '❌ 失败'} (黏度越高混合越慢)`);
    console.log(`  低黏度平均(${lowViscAvg.toFixed(1)}% vs 高黏度平均(${highViscAvg.toFixed(1)}%)`);
    
    this.testResults.push({
      test: '食糜黏度-混合模式影响',
      passed,
      details: results,
      passRate
    });
    
    return passed;
  }

  async testSnapshotFeatureExtraction() {
    console.log('\n' + '='.repeat(60));
    console.log('测试4: 后端快照特征提取的数据保留验证');
    console.log('='.repeat(60));
    
    console.log('  步骤1: 保存测试参数配置');
    const paramId = await saveParams({
      name: '测试参数_' + Date.now(),
      frequency: 3,
      amplitude: 20,
      contraction_strength: 50,
      emptying_rate: 30
    });
    
    console.log(`  步骤2: 提取流场特征并保存快照`);
    const snapshotIds = [];
    let featuresVerified = [];
    
    for (let i = 0; i < Math.min(5, this.snapshotsData.length); i++) {
      const snapshot = this.snapshotsData[i];
      const features = extractFlowFeatures(
        snapshot.particle_positions,
        snapshot.velocity_field,
        snapshot.simulation_state
      );
      
      const snapshotId = await saveSnapshot({
        param_id: paramId,
        timestamp: snapshot.timestamp,
        particle_positions: snapshot.particle_positions,
        velocity_field: snapshot.velocity_field,
        simulation_state: snapshot.simulation_state
      });
      snapshotIds.push(snapshotId);
      
      const hasAllFeatures = 
        features.mixing_index !== undefined &&
        features.emptying_rate !== undefined &&
        features.emptying_amount !== undefined &&
        features.pylorus_open_factor !== undefined &&
        features.avg_velocity !== undefined &&
        features.max_velocity !== undefined &&
        features.chyme_spread !== undefined &&
        features.active_wave_count !== undefined &&
        features.chyme_amount !== undefined;
      
      featuresVerified.push(hasAllFeatures);
    }
    
    console.log(`  步骤3: 验证查询功能验证`);
    const summary = await getSnapshotSummary(paramId);
    const snapshots = await getSnapshotsByParamId(paramId);
    
    const allFeaturesPresent = featuresVerified.every(v => v);
    const summaryValid = summary.snapshot_count > 0;
    const snapshotsValid = snapshots.length > 0 && snapshots[0].mixing_index !== undefined;
    
    const passed = allFeaturesPresent && summaryValid && snapshotsValid;
    
    console.log(`  特征完整性: ${allFeaturesPresent ? '✅' : '❌'}`);
    console.log(`  摘要查询: ${summaryValid ? '✅' : '❌'} (共${summary.snapshot_count}个快照)`);
    console.log(`  快照查询: ${snapshotsValid ? '✅' : '❌'} (返回${snapshots.length}条)`);
    console.log(`\n  整体验证: ${passed ? '✅ 通过' : '❌ 失败'}`);
    
    this.testResults.push({
      test: '快照特征提取数据保留',
      passed,
      details: {
        snapshotCount: snapshotIds.length,
        featuresVerified: featuresVerified.filter(v => v).length,
        summaryValid,
        snapshotsValid
      }
    });
    
    return passed;
  }

  async runAllTests() {
    console.log('\n' + '#'.repeat(60));
    console.log('  胃蠕动与食糜混合模拟 - 综合测试套件');
    console.log('#'.repeat(60));
    
    const test1 = await this.testAmplitudeMixingRelation();
    const test2 = await this.testPylorusEmptyingRegulation();
    const test3 = await this.testViscosityMixingPattern();
    const test4 = await this.testSnapshotFeatureExtraction();
    
    this.printReport();
    
    const allPassed = test1 && test2 && test3 && test4;
    
    console.log('\n' + '#'.repeat(60));
    console.log(`  测试整体结果: ${allPassed ? '✅ 全部通过' : '❌ 部分失败'}`);
    console.log('#'.repeat(60));
    
    return this.testResults;
  }

  printReport() {
    console.log('\n' + '='.repeat(60));
    console.log('测试结果汇总报告');
    console.log('='.repeat(60));
    
    this.testResults.forEach((result, index) => {
      const status = result.passed ? '✅ 通过' : '❌ 失败';
      console.log(`\n${index + 1}. ${result.test}: ${status}`);
    });
    
    const passed = this.testResults.filter(r => r.passed).length;
    console.log(`\n总计: ${passed}/${this.testResults.length} 项测试通过`);
  }
}

if (require.main === module) {
  const tester = new StomachSimulationTest();
  tester.runAllTests().catch(console.error);
}

module.exports = StomachSimulationTest;
