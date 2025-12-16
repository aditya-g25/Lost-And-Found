// backend/server.js
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// Import Models
const Item = require('./models/item');
const User = require('./models/user');

const app = express();

app.use(cors({ origin: '*', methods: ['GET', 'POST', 'PUT', 'DELETE'] }));
app.use(express.json({ limit: '10mb' }));

// Logger to see requests
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`);
  next();
});

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/mydb';
const JWT_SECRET = process.env.JWT_SECRET || 'secret';

mongoose.connect(MONGO_URI)
  .then(() => console.log('✅ MongoDB Connected'))
  .catch(err => console.error('❌ MongoDB Connection Error:', err));

// --- AUTH MIDDLEWARE ---
function authMiddleware(req, res, next) {
  const header = req.headers['authorization'] || '';
  const m = String(header).match(/^Bearer (.+)$/);
  if (!m) { req.userId = null; return next(); }
  try {
    const payload = jwt.verify(m[1], JWT_SECRET);
    req.userId = payload.userId;
  } catch (err) { req.userId = null; }
  next();
}
app.use(authMiddleware);

// --- AUTH ROUTES ---
app.post('/api/register', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!email.endsWith("@bmsce.ac.in")) return res.status(403).json({ error: "Domain restricted" });
    
    const existing = await User.findOne({ email });
    if (existing) return res.status(400).json({ error: "User exists" });

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);
    const newUser = new User({ name, email, passwordHash });
    await newUser.save();
    
    const token = jwt.sign({ userId: newUser._id }, JWT_SECRET);
    res.json({ token, user: { id: newUser._id, name: newUser.name, email: newUser.email } });
  } catch(e) { res.status(500).json({error: e.message}); }
});

app.post('/api/login', async (req, res) => {
   try {
      const { email, password } = req.body;
      const user = await User.findOne({ email });
      if (!user || !await bcrypt.compare(password, user.passwordHash)) return res.status(400).json({ error: "Invalid credentials" });
      const token = jwt.sign({ userId: user._id }, JWT_SECRET);
      res.json({ token, user: { id: user._id, name: user.name, email: user.email } });
   } catch(e) { res.status(500).json({error: e.message}); }
});

// --- ITEM ROUTES ---

// 1. CREATE ITEM (Now saves Category!)
app.post('/api/items', async (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Unauthorized' });
  try {
    // We explicitly read 'category' from the request
    const { title, description, category, location, dateFound, imageUrl } = req.body;
    
    const item = new Item({
      title, 
      description, 
      location: String(location),
      dateFound: dateFound || '', 
      imageUrl: imageUrl || '',
      category: category || 'Others', // Default to Others if missing
      createdBy: req.userId
    });

    await item.save();
    res.status(201).json(item);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// 2. GET ITEMS (Now handles FILTERING!)
app.get('/api/items', async (req, res) => {
  try {
    const { search, category, sort } = req.query;
    
    // Build the query object
    let query = {}; 

    // Search Logic
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } }
      ];
    }

    // Filter Logic
    if (category && category !== 'All') {
      query.category = category;
    }

    // Sort Logic
    let sortOption = { createdAt: -1 };
    if (sort === 'oldest') sortOption = { createdAt: 1 };
    
    const items = await Item.find(query).sort(sortOption);
    res.json(items);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// 3. GET SINGLE ITEM
app.get('/api/items/:id', async (req, res) => {
  try {
    const item = await Item.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found' });
    res.json(item);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// --- CLAIM ROUTES ---
app.post('/api/items/:id/claim', async (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Login required' });
  try {
    const item = await Item.findById(req.params.id);
    let claim = item.claims.find(c => c.userId.toString() === req.userId);
    if (!claim) {
      const user = await User.findById(req.userId);
      item.claims.push({ userId: req.userId, userName: user.name, messages: [] });
      item.status = 'claimed';
      await item.save();
      claim = item.claims[item.claims.length - 1];
    }
    res.json(claim);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/items/:id/claims/:claimId/message', async (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Login required' });
  try {
    const { text } = req.body;
    const item = await Item.findById(req.params.id);
    const claim = item.claims.id(req.params.claimId);
    claim.messages.push({ senderId: req.userId, text: text });
    await item.save();
    res.json(claim.messages);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/items/:id/claims/:claimId', async (req, res) => {
  try {
    const item = await Item.findById(req.params.id);
    const claim = item.claims.id(req.params.claimId);
    res.json(claim);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE ITEM (only owner & only if claimed)
app.delete('/api/items/:id', async (req, res) => {
  if (!req.userId) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const item = await Item.findById(req.params.id);
    if (!item) return res.status(404).json({ error: 'Item not found' });

    // Only creator can delete
    if (item.createdBy.toString() !== req.userId) {
      return res.status(403).json({ error: 'Not allowed' });
    }

    // Only if claimed
    if (item.status !== 'claimed') {
      return res.status(400).json({ error: 'Item not claimed yet' });
    }

    await Item.findByIdAndDelete(req.params.id);
    res.json({ success: true });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


const PORT = 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));