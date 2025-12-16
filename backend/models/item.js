// backend/models/item.js
const mongoose = require('mongoose');

const ClaimSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  userName: { type: String, required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
  messages: { 
    type: [{
      senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      text: String,
      timestamp: { type: Date, default: Date.now }
    }], 
    default: [] 
  },
  createdAt: { type: Date, default: Date.now }
}, { _id: true });

const ItemSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  
  // --- ADDED THIS FIELD ---
  category: { type: String, default: "Others" }, 
  
  location: { type: String, default: "" },
  dateFound: { type: String, default: "" },
  imageUrl: { type: String, default: "" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  createdAt: { type: Date, default: Date.now },
  status: { type: String, enum: ['open', 'claimed'], default: 'open' },
  claims: { type: [ClaimSchema], default: [] }
});

module.exports = mongoose.model("Item", ItemSchema);