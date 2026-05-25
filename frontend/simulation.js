class StomachSimulation {
    constructor() {
        this.canvas = document.getElementById('simulationCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.isRunning = false;
        this.animationId = null;
        this.simulationTime = 0;
        this.lastTime = 0;
        
        this.params = {
            frequency: 3,
            amplitude: 15,
            contraction_strength: 50,
            emptying_rate: 20,
            viscosity: 50
        };
        
        this.stomach = {
            x: 100,
            y: 100,
            width: 600,
            height: 300
        };
        
        this.particles = [];
        this.velocityField = [];
        this.chymeAmount = 100;
        this.mixingLevel = 0;
        this.emptiedAmount = 0;
        this.peristalsisWaves = [];
        
        this.wallVelocityField = [];
        this.pylorusOpenFactor = 0;
        this.currentParamId = null;
        this.snapshotInterval = 1000;
        this.lastSnapshotTime = 0;
        
        this.initParticles();
        this.initVelocityField();
        this.bindEvents();
        this.loadPresets();
    }
    
    initParticles() {
        this.particles = [];
        const centerX = this.stomach.x + this.stomach.width * 0.3;
        const centerY = this.stomach.y + this.stomach.height / 2;
        
        for (let i = 0; i < 300; i++) {
            const angle = Math.random() * Math.PI * 2;
            const radius = Math.random() * 80;
            this.particles.push({
                x: centerX + Math.cos(angle) * radius,
                y: centerY + Math.sin(angle) * radius,
                vx: 0,
                vy: 0,
                type: Math.random() > 0.5 ? 'food' : 'liquid',
                size: 3 + Math.random() * 3
            });
        }
    }
    
    initVelocityField() {
        this.velocityField = [];
        const gridSize = 20;
        for (let x = 0; x < this.canvas.width; x += gridSize) {
            for (let y = 0; y < this.canvas.height; y += gridSize) {
                this.velocityField.push({ x, y, vx: 0, vy: 0 });
            }
        }
    }
    
    bindEvents() {
        const controls = ['frequency', 'amplitude', 'contraction', 'emptying', 'viscosity'];
        controls.forEach(control => {
            const slider = document.getElementById(control);
            const valueDisplay = document.getElementById(control + 'Value');
            slider.addEventListener('input', (e) => {
                valueDisplay.textContent = e.target.value;
                const paramMap = {
                    frequency: 'frequency',
                    amplitude: 'amplitude',
                    contraction: 'contraction_strength',
                    emptying: 'emptying_rate',
                    viscosity: 'viscosity'
                };
                this.params[paramMap[control]] = parseFloat(e.target.value);
            });
        });
        
        document.getElementById('startBtn').addEventListener('click', () => this.start());
        document.getElementById('pauseBtn').addEventListener('click', () => this.pause());
        document.getElementById('resetBtn').addEventListener('click', () => this.reset());
        document.getElementById('saveBtn').addEventListener('click', () => this.saveParams());
        document.getElementById('loadBtn').addEventListener('click', () => this.loadPresets());
        document.getElementById('autoSnapshotBtn').addEventListener('click', () => this.toggleAutoSnapshot());
        document.getElementById('viewSnapshotBtn').addEventListener('click', () => this.viewSnapshotHistory());
    }
    
    toggleAutoSnapshot() {
        const btn = document.getElementById('autoSnapshotBtn');
        if (this.currentParamId) {
            this.autoSnapshotEnabled = !this.autoSnapshotEnabled;
            btn.textContent = this.autoSnapshotEnabled ? '自动快照: 开' : '自动快照: 关';
            btn.className = this.autoSnapshotEnabled ? 'btn btn-success' : 'btn btn-info';
        } else {
            alert('请先保存参数配置，开启自动快照需要关联参数ID');
        }
    }
    
    async viewSnapshotHistory() {
        if (!this.currentParamId) {
            alert('请先保存参数配置');
            return;
        }
        
        try {
            const response = await fetch(`/api/snapshots/${this.currentParamId}/summary`);
            const summary = await response.json();
            
            const historyDiv = document.getElementById('snapshotHistory');
            historyDiv.innerHTML = `
                <div style="font-size: 12px;">
                    <p><strong>快照总数:</strong> ${summary.snapshot_count || 0}</p>
                    <p><strong>平均混合指数:</strong> ${(summary.avg_mixing_index || 0).toFixed(1)}%</p>
                    <p><strong>最大混合指数:</strong> ${(summary.max_mixing_index || 0).toFixed(1)}%</p>
                    <p><strong>最终排空量:</strong> ${(summary.final_emptying || 0).toFixed(1)}%</p>
                    <p><strong>平均幽门开放:</strong> ${((summary.avg_pylorus_open || 0) * 100).toFixed(1)}%</p>
                </div>
            `;
        } catch (error) {
            console.error('获取快照历史失败:', error);
        }
    }
    
    async saveSnapshot() {
        if (!this.currentParamId) return;
        
        const simulationState = {
            mixingLevel: this.mixingLevel,
            emptiedAmount: this.emptiedAmount,
            pylorusOpenFactor: this.pylorusOpenFactor,
            waveCount: this.peristalsisWaves.length,
            chymeAmount: this.chymeAmount,
            emptyingRate: this.params.emptying_rate
        };
        
        try {
            await fetch('/api/snapshots', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    param_id: this.currentParamId,
                    timestamp: this.simulationTime,
                    particle_positions: this.particles.slice(0, 50),
                    velocity_field: this.velocityField.slice(0, 30),
                    simulation_state: simulationState
                })
            });
        } catch (error) {
            console.error('保存快照失败:', error);
        }
    }
    
    start() {
        if (!this.isRunning) {
            this.isRunning = true;
            this.lastTime = performance.now();
            this.animate();
        }
    }
    
    pause() {
        this.isRunning = false;
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
        }
    }
    
    reset() {
        this.pause();
        this.simulationTime = 0;
        this.chymeAmount = 100;
        this.mixingLevel = 0;
        this.emptiedAmount = 0;
        this.peristalsisWaves = [];
        this.initParticles();
        this.updateStatus();
        this.draw();
    }
    
    animate(currentTime) {
        if (!this.isRunning) return;
        
        const deltaTime = (currentTime - this.lastTime) / 1000;
        this.lastTime = currentTime;
        this.simulationTime += deltaTime;
        
        this.updatePeristalsis(deltaTime);
        this.updateFluidDynamics(deltaTime);
        this.updateParticles(deltaTime);
        this.updateMixing();
        this.updateEmptying(deltaTime);
        this.updateStatus();
        this.draw();
        
        if (this.autoSnapshotEnabled && 
            this.simulationTime - this.lastSnapshotTime >= this.snapshotInterval / 1000) {
            this.saveSnapshot();
            this.lastSnapshotTime = this.simulationTime;
        }
        
        this.animationId = requestAnimationFrame((t) => this.animate(t));
    }
    
    getStomachWallRadius(x) {
        const stomachLeft = this.stomach.x + 30;
        const stomachRight = this.stomach.x + this.stomach.width - 20;
        const baseRadius = (this.stomach.height / 2 - 20);
        
        const progressX = Math.max(0, Math.min(1, (x - stomachLeft) / (stomachRight - stomachLeft)));
        let radius = baseRadius * (1 - progressX * 0.6);
        
        this.peristalsisWaves.forEach(wave => {
            const dx = x - wave.x;
            const distance = Math.abs(dx);
            const waveWidth = 80;
            
            if (distance < waveWidth) {
                const contraction = (1 - distance / waveWidth) * wave.strength * (this.params.amplitude / 15);
                radius *= (1 - contraction * 0.5);
            }
        });
        
        return radius;
    }
    
    getWallVelocity(x, y) {
        const stomachCenterY = this.stomach.y + this.stomach.height / 2;
        const baseRadius = (this.stomach.height / 2 - 20);
        const progressX = (x - this.stomach.x - 30) / (this.stomach.width - 50);
        const normalizedY = (y - stomachCenterY) / baseRadius;
        
        let wallVy = 0;
        let wallVx = 0;
        
        this.peristalsisWaves.forEach(wave => {
            const dx = x - wave.x;
            const distance = Math.abs(dx);
            const waveWidth = 80;
            
            if (distance < waveWidth) {
                const influence = (1 - distance / waveWidth) * wave.strength;
                const contractionSpeed = -Math.sign(dx) * 200 * influence * (this.params.amplitude / 15);
                
                wallVy += normalizedY * contractionSpeed * 0.3;
                wallVx += contractionSpeed * 0.1 * (1 - Math.abs(normalizedY));
            }
        });
        
        return { vx: wallVx, vy: wallVy };
    }
    
    updatePeristalsis(deltaTime) {
        const waveSpeed = 200;
        
        if (this.params.frequency <= 0) {
            this.peristalsisWaves = [];
            return;
        }
        
        const waveInterval = 60 / this.params.frequency;
        
        if (this.peristalsisWaves.length === 0 || 
            this.simulationTime - this.peristalsisWaves[this.peristalsisWaves.length - 1].startTime > waveInterval) {
            this.peristalsisWaves.push({
                x: this.stomach.x + 50,
                startTime: this.simulationTime,
                strength: this.params.contraction_strength / 100
            });
        }
        
        this.peristalsisWaves = this.peristalsisWaves.filter(wave => {
            wave.x += waveSpeed * deltaTime;
            return wave.x < this.stomach.x + this.stomach.width;
        });
    }
    
    updateFluidDynamics(deltaTime) {
        const stomachCenterY = this.stomach.y + this.stomach.height / 2;
        const wallEffectRadius = 40;
        
        this.velocityField.forEach(point => {
            point.vx = 0;
            point.vy = 0;
            
            const wallVelocity = this.getWallVelocity(point.x, point.y);
            
            const currentRadius = this.getStomachWallRadius(point.x);
            const distFromCenter = Math.abs(point.y - stomachCenterY);
            
            if (distFromCenter > currentRadius - wallEffectRadius) {
                const wallProximity = 1 - (currentRadius - distFromCenter) / wallEffectRadius;
                const clampedProximity = Math.max(0, Math.min(1, wallProximity));
                
                point.vx += wallVelocity.vx * clampedProximity;
                point.vy += wallVelocity.vy * clampedProximity;
            }
            
            this.peristalsisWaves.forEach(wave => {
                const dx = point.x - wave.x;
                const distance = Math.abs(dx);
                const waveWidth = 80;
                
                if (distance < waveWidth) {
                    const influence = (1 - distance / waveWidth) * wave.strength;
                    const perpX = (point.y - stomachCenterY) / (this.stomach.height / 2);
                    
                    point.vx += 50 * influence * this.params.amplitude / 15;
                    point.vy += perpX * 30 * influence * this.params.amplitude / 15;
                }
            });
            
            if (this.params.frequency > 0) {
                const distToPylorus = this.stomach.x + this.stomach.width - point.x;
                if (distToPylorus < 150 && distToPylorus > 0) {
                    const pylorusInfluence = (1 - distToPylorus / 150) * (this.params.emptying_rate / 20);
                    point.vx += pylorusInfluence * 40;
                }
            }
        });
    }
    
    updateParticles(deltaTime) {
        const hasPeristalsis = this.params.frequency > 0;
        const viscosityDamping = 0.7 + (this.params.viscosity / 100) * 0.45;
        const diffusionFactor = 1 - (this.params.viscosity / 100) * 0.8;
        const stomachCenterY = this.stomach.y + this.stomach.height / 2;
        const stomachLeft = this.stomach.x + 30;
        const stomachRight = this.stomach.x + this.stomach.width - 20;
        const wallEffectDistance = 30;
        
        this.particles.forEach(particle => {
            let nearestVx = 0;
            let nearestVy = 0;
            let minDist = Infinity;
            
            this.velocityField.forEach(point => {
                const dist = Math.sqrt((particle.x - point.x) ** 2 + (particle.y - point.y) ** 2);
                if (dist < minDist) {
                    minDist = dist;
                    nearestVx = point.vx;
                    nearestVy = point.vy;
                }
            });
            
            if (hasPeristalsis) {
                particle.vx = particle.vx * viscosityDamping + nearestVx * 0.1;
                particle.vy = particle.vy * viscosityDamping + nearestVy * 0.1;
                particle.vx += (Math.random() - 0.5) * 5 * diffusionFactor;
                particle.vy += (Math.random() - 0.5) * 5 * diffusionFactor;
                
                const currentRadius = this.getStomachWallRadius(particle.x);
                const distFromCenter = particle.y - stomachCenterY;
                const absDistFromCenter = Math.abs(distFromCenter);
                
                if (absDistFromCenter > currentRadius - wallEffectDistance) {
                    const wallVelocity = this.getWallVelocity(particle.x, particle.y);
                    const wallProximity = 1 - (currentRadius - absDistFromCenter) / wallEffectDistance;
                    const clampedProximity = Math.max(0, Math.min(1, wallProximity));
                    
                    particle.vx += wallVelocity.vx * clampedProximity * 0.5;
                    particle.vy += wallVelocity.vy * clampedProximity * 0.5;
                }
            } else {
                particle.vx = particle.vx * 0.95;
                particle.vy = particle.vy * 0.95;
            }
            
            particle.x += particle.vx * deltaTime;
            particle.y += particle.vy * deltaTime;
            
            const currentRadius = this.getStomachWallRadius(particle.x);
            const distFromCenter = particle.y - stomachCenterY;
            const absDistFromCenter = Math.abs(distFromCenter);
            
            if (absDistFromCenter > currentRadius) {
                const pushBack = (absDistFromCenter - currentRadius) * 0.6;
                const direction = distFromCenter > 0 ? -1 : 1;
                
                particle.y += pushBack * direction;
                particle.vy *= 0.3;
                
                if (hasPeristalsis) {
                    const wallVelocity = this.getWallVelocity(particle.x, particle.y);
                    particle.vx += wallVelocity.vx * 0.3;
                    particle.vy += wallVelocity.vy * 0.3;
                }
            }
            
            if (particle.x < stomachLeft) {
                particle.x = stomachLeft;
                particle.vx *= -0.5;
            }
            
            if (particle.x > stomachRight) {
                particle.vx *= 0.95;
            }
        });
        
        const pylorusX = this.stomach.x + this.stomach.width - 10;
        this.particles = this.particles.filter(p => {
            if (p.x > pylorusX + 30) {
                return false;
            }
            return true;
        });
    }
    
    updateMixing() {
        if (this.particles.length < 2) return;
        
        let totalDistance = 0;
        const foodParticles = this.particles.filter(p => p.type === 'food');
        const liquidParticles = this.particles.filter(p => p.type === 'liquid');
        
        if (foodParticles.length > 0 && liquidParticles.length > 0) {
            foodParticles.forEach(food => {
                liquidParticles.forEach(liquid => {
                    totalDistance += Math.sqrt((food.x - liquid.x) ** 2 + (food.y - liquid.y) ** 2);
                });
            });
            
            const avgDistance = totalDistance / (foodParticles.length * liquidParticles.length);
            const maxDistance = 200;
            this.mixingLevel = Math.min(100, Math.max(0, (1 - avgDistance / maxDistance) * 100));
        }
    }
    
    updateEmptying(deltaTime) {
        const pylorusX = this.stomach.x + this.stomach.width - 10;
        const pylorusTriggerZone = pylorusX - 60;
        const pylorusOpenWindow = 80;
        
        let maxWaveStrength = 0;
        let nearestWaveDist = Infinity;
        
        this.peristalsisWaves.forEach(wave => {
            const distToPylorus = pylorusX - wave.x;
            if (distToPylorus > -pylorusOpenWindow && distToPylorus < pylorusOpenWindow) {
                const waveStrength = Math.max(0, 1 - Math.abs(distToPylorus) / pylorusOpenWindow);
                const effectiveStrength = waveStrength * wave.strength * (this.params.amplitude / 15);
                if (effectiveStrength > maxWaveStrength) {
                    maxWaveStrength = effectiveStrength;
                    nearestWaveDist = distToPylorus;
                }
            }
        });
        
        this.pylorusOpenFactor = maxWaveStrength;
        
        const particlesNearPylorus = this.particles.filter(p => p.x > pylorusX - 30 && p.x < pylorusX + 20);
        
        if (this.pylorusOpenFactor > 0.1) {
            const emptyingProbability = (this.params.emptying_rate / 100) * deltaTime * 0.5 * this.pylorusOpenFactor * 3;
            particlesNearPylorus.forEach(particle => {
                if (Math.random() < emptyingProbability) {
                    particle.x = pylorusX + 50;
                    particle.vx = 100;
                    particle.vy = 0;
                }
            });
        }
        
        const remainingParticles = this.particles.filter(p => p.x < pylorusX + 30).length;
        this.chymeAmount = (remainingParticles / 300) * 100;
        this.emptiedAmount = 100 - this.chymeAmount;
    }
    
    updateStatus() {
        document.getElementById('simTime').textContent = this.simulationTime.toFixed(1);
        document.getElementById('chymeAmount').textContent = this.chymeAmount.toFixed(1);
        document.getElementById('mixingLevel').textContent = this.mixingLevel.toFixed(0);
        document.getElementById('emptiedAmount').textContent = this.emptiedAmount.toFixed(1);
        document.getElementById('pylorusOpen').textContent = (this.pylorusOpenFactor * 100).toFixed(0);
        document.getElementById('waveCount').textContent = this.peristalsisWaves.length;
    }
    
    draw() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        
        this.drawStomachBackground();
        this.drawStomachOutline();
        this.drawPeristalsisWaves();
        this.drawParticles();
        this.drawPylorus();
    }
    
    drawStomachBackground() {
        const ctx = this.ctx;
        const centerX = this.stomach.x + this.stomach.width / 2;
        const centerY = this.stomach.y + this.stomach.height / 2;
        
        ctx.save();
        const gradient = ctx.createRadialGradient(centerX, centerY, 0, centerX, centerY, 200);
        gradient.addColorStop(0, 'rgba(255, 245, 230, 0.8)');
        gradient.addColorStop(1, 'rgba(255, 220, 180, 0.4)');
        
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.ellipse(centerX, centerY, this.stomach.width / 2, this.stomach.height / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }
    
    drawStomachOutline() {
        const ctx = this.ctx;
        const stomachLeft = this.stomach.x + 30;
        const stomachRight = this.stomach.x + this.stomach.width - 20;
        const centerY = this.stomach.y + this.stomach.height / 2;
        
        ctx.save();
        ctx.strokeStyle = '#d4a574';
        ctx.lineWidth = 4;
        
        ctx.beginPath();
        
        const step = 5;
        ctx.moveTo(stomachLeft, centerY);
        
        for (let x = stomachLeft; x <= stomachRight; x += step) {
            const radius = this.getStomachWallRadius(x);
            ctx.lineTo(x, centerY - radius);
        }
        
        for (let x = stomachRight; x >= stomachLeft; x -= step) {
            const radius = this.getStomachWallRadius(x);
            ctx.lineTo(x, centerY + radius);
        }
        
        ctx.closePath();
        ctx.stroke();
        
        ctx.strokeStyle = 'rgba(212, 165, 116, 0.3)';
        ctx.lineWidth = 2;
        for (let i = 1; i <= 2; i++) {
            ctx.beginPath();
            const offset = i * 8;
            ctx.moveTo(stomachLeft + offset, centerY);
            for (let x = stomachLeft + offset; x <= stomachRight - offset; x += step) {
                const radius = this.getStomachWallRadius(x) - offset * 0.5;
                ctx.lineTo(x, centerY - radius);
            }
            for (let x = stomachRight - offset; x >= stomachLeft + offset; x -= step) {
                const radius = this.getStomachWallRadius(x) - offset * 0.5;
                ctx.lineTo(x, centerY + radius);
            }
            ctx.closePath();
            ctx.stroke();
        }
        ctx.restore();
    }
    
    drawPeristalsisWaves() {
        const ctx = this.ctx;
        const centerY = this.stomach.y + this.stomach.height / 2;
        
        this.peristalsisWaves.forEach(wave => {
            const progress = (wave.x - this.stomach.x) / this.stomach.width;
            const waveHeight = (this.stomach.height / 2 - 20) * (1 - progress * 0.5);
            
            ctx.save();
            const gradient = ctx.createLinearGradient(wave.x - 40, centerY - waveHeight, wave.x + 40, centerY + waveHeight);
            gradient.addColorStop(0, 'rgba(255, 107, 107, 0)');
            gradient.addColorStop(0.5, `rgba(255, 107, 107, ${0.6 * wave.strength})`);
            gradient.addColorStop(1, 'rgba(255, 107, 107, 0)');
            
            ctx.fillStyle = gradient;
            ctx.beginPath();
            ctx.moveTo(wave.x - 50, centerY - waveHeight * 0.8);
            ctx.quadraticCurveTo(wave.x, centerY - waveHeight, wave.x + 50, centerY - waveHeight * 0.8);
            ctx.lineTo(wave.x + 50, centerY + waveHeight * 0.8);
            ctx.quadraticCurveTo(wave.x, centerY + waveHeight, wave.x - 50, centerY + waveHeight * 0.8);
            ctx.closePath();
            ctx.fill();
            
            ctx.strokeStyle = `rgba(255, 80, 80, ${0.8 * wave.strength})`;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(wave.x - 40, centerY - waveHeight * 0.6);
            ctx.quadraticCurveTo(wave.x, centerY - waveHeight * 0.9, wave.x + 40, centerY - waveHeight * 0.6);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(wave.x - 40, centerY + waveHeight * 0.6);
            ctx.quadraticCurveTo(wave.x, centerY + waveHeight * 0.9, wave.x + 40, centerY + waveHeight * 0.6);
            ctx.stroke();
            
            ctx.restore();
        });
    }
    
    drawParticles() {
        const ctx = this.ctx;
        
        this.particles.forEach(particle => {
            ctx.save();
            
            if (particle.type === 'food') {
                const gradient = ctx.createRadialGradient(particle.x, particle.y, 0, particle.x, particle.y, particle.size);
                gradient.addColorStop(0, '#f6d365');
                gradient.addColorStop(1, '#fda085');
                ctx.fillStyle = gradient;
            } else {
                const gradient = ctx.createRadialGradient(particle.x, particle.y, 0, particle.x, particle.y, particle.size);
                gradient.addColorStop(0, 'rgba(135, 206, 250, 0.8)');
                gradient.addColorStop(1, 'rgba(100, 149, 237, 0.6)');
                ctx.fillStyle = gradient;
            }
            
            ctx.beginPath();
            ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
            ctx.fill();
            
            ctx.restore();
        });
    }
    
    drawPylorus() {
        const ctx = this.ctx;
        const pylorusX = this.stomach.x + this.stomach.width - 15;
        const pylorusY = this.stomach.y + this.stomach.height / 2;
        
        ctx.save();
        
        const openSize = 6 + this.pylorusOpenFactor * 8;
        const glowIntensity = 0.3 + this.pylorusOpenFactor * 0.5;
        
        const gradient = ctx.createRadialGradient(pylorusX, pylorusY, 0, pylorusX, pylorusY, 30);
        gradient.addColorStop(0, this.pylorusOpenFactor > 0.1 ? `rgba(255, 140, 100, ${glowIntensity})` : '#4ecdc4');
        gradient.addColorStop(0.7, this.pylorusOpenFactor > 0.1 ? `rgba(255, 100, 80, ${glowIntensity * 0.6})` : '#44a08d');
        gradient.addColorStop(1, 'rgba(68, 160, 141, 0)');
        
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.ellipse(pylorusX, pylorusY, 25, 18, 0, 0, Math.PI * 2);
        ctx.fill();
        
        ctx.fillStyle = this.pylorusOpenFactor > 0.1 ? '#ff6b4a' : '#2d8a7f';
        ctx.beginPath();
        ctx.ellipse(pylorusX + 5, pylorusY, openSize, openSize * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
        
        if (this.pylorusOpenFactor > 0.1) {
            ctx.strokeStyle = `rgba(255, 200, 100, ${this.pylorusOpenFactor})`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(pylorusX + 5, pylorusY, openSize + 3, openSize * 0.7 + 2, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        
        const openPercent = Math.round(this.pylorusOpenFactor * 100);
        ctx.fillStyle = '#ffffff';
        ctx.font = '10px Arial';
        ctx.textAlign = 'center';
        ctx.fillText(openPercent > 0 ? `幽门(${openPercent}%)` : '幽门', pylorusX, pylorusY + 35);
        
        const pylorusTriggerZone = pylorusX - 60;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(pylorusTriggerZone, this.stomach.y + 20);
        ctx.lineTo(pylorusTriggerZone, this.stomach.y + this.stomach.height - 20);
        ctx.stroke();
        ctx.setLineDash([]);
        
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.font = '9px Arial';
        ctx.fillText('触发区', pylorusTriggerZone, this.stomach.y + 15);
        
        ctx.restore();
    }
    
    async saveParams() {
        const name = document.getElementById('presetName').value.trim();
        if (!name) {
            alert('请输入参数名称');
            return;
        }
        
        const data = {
            name,
            frequency: this.params.frequency,
            amplitude: this.params.amplitude,
            contraction_strength: this.params.contraction_strength,
            emptying_rate: this.params.emptying_rate,
            viscosity: this.params.viscosity
        };
        
        try {
            const response = await fetch('/api/params', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            
            if (response.ok) {
                const result = await response.json();
                this.currentParamId = result.id;
                alert(`参数保存成功 (ID: ${this.currentParamId})，可以开启自动快照`);
                this.loadPresets();
            }
        } catch (error) {
            console.error('保存失败:', error);
        }
    }
    
    async loadPresets() {
        try {
            const response = await fetch('/api/params');
            const presets = await response.json();
            
            const presetList = document.getElementById('presetList');
            presetList.innerHTML = '';
            
            presets.forEach(preset => {
                const item = document.createElement('div');
                item.className = 'preset-item';
                item.innerHTML = `
                    <div><strong>${preset.name}</strong></div>
                    <div style="font-size: 0.8em; color: #888;">
                        频率:${preset.frequency} | 幅度:${preset.amplitude} | 黏度:${preset.viscosity || 50}%
                    </div>
                `;
                item.addEventListener('click', () => this.applyPreset(preset));
                presetList.appendChild(item);
            });
        } catch (error) {
            console.error('加载失败:', error);
        }
    }
    
    applyPreset(preset) {
        this.currentParamId = preset.id;
        this.params.frequency = preset.frequency;
        this.params.amplitude = preset.amplitude;
        this.params.contraction_strength = preset.contraction_strength;
        this.params.emptying_rate = preset.emptying_rate;
        this.params.viscosity = preset.viscosity || 50;
        
        document.getElementById('frequency').value = preset.frequency;
        document.getElementById('frequencyValue').textContent = preset.frequency;
        document.getElementById('amplitude').value = preset.amplitude;
        document.getElementById('amplitudeValue').textContent = preset.amplitude;
        document.getElementById('contraction').value = preset.contraction_strength;
        document.getElementById('contractionValue').textContent = preset.contraction_strength;
        document.getElementById('emptying').value = preset.emptying_rate;
        document.getElementById('emptyingValue').textContent = preset.emptying_rate;
        document.getElementById('viscosity').value = this.params.viscosity;
        document.getElementById('viscosityValue').textContent = this.params.viscosity;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const simulation = new StomachSimulation();
    simulation.draw();
});
