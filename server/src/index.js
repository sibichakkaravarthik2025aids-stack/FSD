import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';

const app = express();
const server = http.createServer(app);
const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
const io = new Server(server, { cors: { origin: clientUrl } });
app.use(cors({ origin: clientUrl }));
app.use(express.json({ limit: '100kb' }));

const playlistSchema = new mongoose.Schema({ name: { type: String, required: true, trim: true, maxlength: 80 }, description: { type: String, default: '', maxlength: 300 }, songs: { type: [String], default: [] }, isPublic: { type: Boolean, default: false } }, { _id: true });
const historySchema = new mongoose.Schema({ songId: { type: String, required: true }, playedAt: { type: Date, default: Date.now } }, { _id: false });
const songSchema = new mongoose.Schema({ title: String, artist: String, album: String, genre: String, cover: String, audioUrl: String, plays: { type: Number, default: 0 } }, { timestamps: true });
const userSchema = new mongoose.Schema({ name: { type: String, required: true, trim: true, maxlength: 80 }, email: { type: String, unique: true, lowercase: true, trim: true }, password: { type: String, required: true }, favorites: { type: [String], default: [] }, playlists: { type: [playlistSchema], default: [] }, history: { type: [historySchema], default: [] } }, { timestamps: true });
const Song = mongoose.model('Song', songSchema);
const User = mongoose.model('User', userSchema);

const demoSongs = [
  { _id: 'demo-1', title: 'Midnight City', artist: 'M83', album: "Hurry Up, We're Dreaming", genre: 'Electronic', cover: 'https://images.unsplash.com/photo-1519608487953-e999c86e7455?w=600', audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3', plays: 9821 },
  { _id: 'demo-2', title: 'Golden Hour', artist: 'JVKE', album: 'this is what ____ feels like', genre: 'Pop', cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=600', audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3', plays: 8750 },
  { _id: 'demo-3', title: 'Weightless', artist: 'Marconi Union', album: 'Weightless', genre: 'Chill', cover: 'https://images.unsplash.com/photo-1519608487953-e999c86e7455?w=600', audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3', plays: 7432 },
  { _id: 'demo-4', title: 'Electric Feel', artist: 'MGMT', album: 'Oracular Spectacular', genre: 'Rock', cover: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?w=600', audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-4.mp3', plays: 6910 },
  { _id: 'demo-5', title: 'Ocean Drive', artist: 'Duke Dumont', album: 'EP1', genre: 'Electronic', cover: 'https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=600', audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-5.mp3', plays: 6210 },
  { _id: 'demo-6', title: 'Sunset Lover', artist: 'Petit Biscuit', album: 'Presence', genre: 'Hip-Hop', cover: 'https://images.unsplash.com/photo-1500534623283-312aade485b7?w=600', audioUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-6.mp3', plays: 5900 }
];
const demoUsers = new Map();
const mongoReady = () => mongoose.connection.readyState === 1;
const tokenFor = user => jwt.sign({ id: String(user._id || user.id), email: user.email }, process.env.JWT_SECRET || 'dev-secret-change-me', { expiresIn: '7d' });
const publicUser = user => ({ id: String(user._id || user.id), name: user.name, email: user.email, favorites: user.favorites || [], playlists: user.playlists || [], history: user.history || [] });
const auth = async (req, res, next) => { try { const token = (req.headers.authorization || '').replace('Bearer ', ''); const data = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret-change-me'); req.user = mongoReady() ? await User.findById(data.id) : demoUsers.get(data.id); if (!req.user) return res.status(401).json({ message: 'User not found' }); next(); } catch { res.status(401).json({ message: 'Please sign in to continue' }); } };
const optionalAuth = async (req, _res, next) => { try { const token = (req.headers.authorization || '').replace('Bearer ', ''); if (token) { const data = jwt.verify(token, process.env.JWT_SECRET || 'dev-secret-change-me'); req.user = mongoReady() ? await User.findById(data.id) : demoUsers.get(data.id); } } catch { /* anonymous playback is supported */ } next(); };
const allSongs = async () => mongoReady() ? Song.find().lean() : demoSongs;
const findSong = async id => mongoReady() ? Song.findById(id).lean() : demoSongs.find(song => song._id === id);
const trending = async () => (await allSongs()).sort((a, b) => (b.plays || 0) - (a.plays || 0)).slice(0, 6);
const saveUser = async user => { if (mongoReady() && user.save) await user.save(); };

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'TuneBox API', storage: mongoReady() ? 'mongodb' : 'temporary-memory' }));
app.post('/api/auth/register', async (req, res) => { try { const name = String(req.body.name || '').trim(); const email = String(req.body.email || '').trim().toLowerCase(); const password = String(req.body.password || ''); if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || password.length < 6) return res.status(400).json({ message: 'Enter a valid name, email and password (6+ characters)' }); if (mongoReady()) { if (await User.exists({ email })) return res.status(409).json({ message: 'Email already registered' }); } else if ([...demoUsers.values()].some(user => user.email === email)) return res.status(409).json({ message: 'Email already registered' }); const user = mongoReady() ? await User.create({ name, email, password: await bcrypt.hash(password, 10) }) : { id: `local-${Date.now()}`, name, email, password: await bcrypt.hash(password, 10), favorites: [], playlists: [], history: [] }; if (!mongoReady()) demoUsers.set(user.id, user); res.status(201).json({ token: tokenFor(user), user: publicUser(user), storage: mongoReady() ? 'mongodb' : 'temporary-memory' }); } catch (error) { res.status(500).json({ message: error.message }); } });
app.post('/api/auth/login', async (req, res) => { try { const email = String(req.body.email || '').trim().toLowerCase(); const user = mongoReady() ? await User.findOne({ email }) : [...demoUsers.values()].find(item => item.email === email); if (!user || !(await bcrypt.compare(String(req.body.password || ''), user.password))) return res.status(401).json({ message: 'Incorrect email or password' }); res.json({ token: tokenFor(user), user: publicUser(user) }); } catch (error) { res.status(500).json({ message: error.message }); } });
app.get('/api/songs', async (req, res) => { const q = String(req.query.q || '').toLowerCase(); const genre = String(req.query.genre || '').toLowerCase(); const songs = await allSongs(); res.json(songs.filter(song => (!genre || String(song.genre).toLowerCase() === genre) && (!q || [song.title, song.artist, song.album, song.genre].some(value => String(value || '').toLowerCase().includes(q)))).sort((a, b) => (b.plays || 0) - (a.plays || 0))); });
app.get('/api/songs/trending', async (_req, res) => res.json(await trending()));
app.post('/api/songs/:id/play', optionalAuth, async (req, res) => { try { const song = mongoReady() ? await Song.findByIdAndUpdate(req.params.id, { $inc: { plays: 1 } }, { new: true }).lean() : demoSongs.find(item => item._id === req.params.id); if (!song) return res.status(404).json({ message: 'Song not found' }); if (!mongoReady()) song.plays = (song.plays || 0) + 1; if (req.user) { const history = req.user.history || []; const recent = history.filter(item => item.songId !== req.params.id); recent.unshift({ songId: req.params.id, playedAt: new Date() }); req.user.history = recent.slice(0, 30); await saveUser(req.user); } const latest = await trending(); io.emit('trending:update', latest); res.json(song); } catch (error) { res.status(500).json({ message: error.message }); } });
app.get('/api/me', auth, (req, res) => res.json(publicUser(req.user)));
app.patch('/api/me', auth, async (req, res) => { const name = String(req.body.name || '').trim(); if (name.length < 2 || name.length > 80) return res.status(400).json({ message: 'Name must be between 2 and 80 characters' }); req.user.name = name; await saveUser(req.user); res.json(publicUser(req.user)); });
app.post('/api/me/favorites/:songId', auth, async (req, res) => { if (!(await findSong(req.params.songId))) return res.status(404).json({ message: 'Song not found' }); const list = req.user.favorites || []; req.user.favorites = list.includes(req.params.songId) ? list.filter(id => id !== req.params.songId) : [...new Set([...list, req.params.songId])]; await saveUser(req.user); res.json({ favorites: req.user.favorites }); });
app.get('/api/me/history', auth, async (req, res) => { const songs = await allSongs(); const items = (req.user.history || []).map(item => ({ ...item, song: songs.find(song => String(song._id) === item.songId) })).filter(item => item.song); res.json(items); });
app.get('/api/me/recommendations', auth, async (req, res) => { const songs = await allSongs(); const preferredIds = new Set(req.user.favorites || []); const historyIds = new Set((req.user.history || []).map(item => item.songId)); const preferredGenres = new Set(songs.filter(song => preferredIds.has(String(song._id))).map(song => song.genre)); const result = songs.filter(song => !preferredIds.has(String(song._id))).sort((a, b) => { const score = song => (preferredGenres.has(song.genre) ? 100000 : 0) + (historyIds.has(String(song._id)) ? 1000 : 0) + (song.plays || 0); return score(b) - score(a); }).slice(0, 6); res.json(result); });
app.post('/api/me/playlists', auth, async (req, res) => { const name = String(req.body.name || '').trim(); if (!name || name.length > 80) return res.status(400).json({ message: 'Playlist name is required (maximum 80 characters)' }); req.user.playlists.push({ name, description: String(req.body.description || '').slice(0, 300), songs: [], isPublic: false }); await saveUser(req.user); res.status(201).json({ playlists: req.user.playlists }); });
app.patch('/api/me/playlists/:index', auth, async (req, res) => { const playlist = req.user.playlists[Number(req.params.index)]; const name = String(req.body.name || '').trim(); if (!playlist || !name) return res.status(400).json({ message: 'Playlist and name are required' }); playlist.name = name.slice(0, 80); if (req.body.description !== undefined) playlist.description = String(req.body.description).slice(0, 300); await saveUser(req.user); res.json({ playlists: req.user.playlists }); });
app.delete('/api/me/playlists/:index', auth, async (req, res) => { const index = Number(req.params.index); if (!req.user.playlists[index]) return res.status(404).json({ message: 'Playlist not found' }); req.user.playlists.splice(index, 1); await saveUser(req.user); res.json({ playlists: req.user.playlists }); });
app.post('/api/me/playlists/:index/songs/:songId', auth, async (req, res) => { const playlist = req.user.playlists[Number(req.params.index)]; if (!playlist) return res.status(404).json({ message: 'Playlist not found' }); if (!(await findSong(req.params.songId))) return res.status(404).json({ message: 'Song not found' }); if (!playlist.songs.includes(req.params.songId)) playlist.songs.push(req.params.songId); await saveUser(req.user); res.json({ playlists: req.user.playlists }); });
app.delete('/api/me/playlists/:index/songs/:songId', auth, async (req, res) => { const playlist = req.user.playlists[Number(req.params.index)]; if (!playlist) return res.status(404).json({ message: 'Playlist not found' }); playlist.songs = playlist.songs.filter(id => id !== req.params.songId); await saveUser(req.user); res.json({ playlists: req.user.playlists }); });
app.get('/api/shared/:userId/:index', async (req, res) => { const user = mongoReady() ? await User.findById(req.params.userId) : demoUsers.get(req.params.userId); const playlist = user?.playlists?.[Number(req.params.index)]; if (!playlist || !playlist.isPublic) return res.status(404).json({ message: 'Shared playlist not found' }); res.json({ name: playlist.name, description: playlist.description, songs: playlist.songs }); });

io.on('connection', socket => socket.emit('connected', { message: 'Live trending updates enabled' }));
const PORT = process.env.PORT || 5000;
if (process.env.MONGODB_URI) mongoose.connect(process.env.MONGODB_URI).then(() => console.log('MongoDB connected')).catch(error => console.warn('MongoDB unavailable; using temporary demo mode:', error.message));
server.listen(PORT, () => console.log(`TuneBox API running on http://localhost:${PORT}`));
