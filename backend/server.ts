import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { existsSync } from 'node:fs';
import authRoutes from './routes/auth.js';
import classesRoutes from './routes/classes.js';
import aiRoutes from './routes/ai.js';
import studentRoutes from './routes/student.js';
import adminRoutes from './routes/admin.js';
import teacherRoutes from './routes/teacher.js';
import agentSessionRoutes from './routes/agentSession.js';
import { runMigrations } from './db/migrate.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/auth', agentSessionRoutes);
app.use('/api/classes', classesRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/teacher', teacherRoutes);

app.get('/health', (req, res) => {
  res.json({ status: 'Server is running' });
});

// Serve the built frontend on Render/production.
const frontendDistPath = path.resolve(process.cwd(), 'frontend', 'dist');
const frontendIndexPath = path.join(frontendDistPath, 'index.html');
const hasFrontendDist = existsSync(frontendIndexPath);

if (hasFrontendDist) {
  app.use(express.static(frontendDistPath));

  // SPA fallback (must be after API routes).
  app.get('*', (req, res) => {
    res.sendFile(frontendIndexPath);
  });
}

runMigrations()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`\n✅ Backend server running: http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to run migrations:', err);
    process.exit(1);
  });

export default app;
