const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const axios = require('axios');

const app = express();
app.use(cors());
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: false
});

const TMDB_KEY = process.env.TMDB_KEY || 'fd02ad786a43d6ec5f8ef95ad2056352';

pool.connect((err, client, release) => {
  if (err) {
    console.error('❌ Database error:', err);
  } else {
    console.log('✅ Database connected');
    release();
  }
});

// Search movies from TMDB
app.get('/api/search', async (req, res) => {
  const { q } = req.query;
  if (!q) return res.status(400).json({ error: 'Query required' });
  
  try {
    const response = await axios.get(
      `https://api.themoviedb.org/3/search/movie?api_key=${TMDB_KEY}&query=${encodeURIComponent(q)}`
    );
    
    const movies = response.data.results.slice(0, 10).map(m => ({
      tmdb_id: m.id,
      title: m.title,
      year: m.release_date?.split('-')[0] || 'N/A',
      poster: m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : null,
      overview: m.overview
    }));
    
    res.json(movies);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Search failed' });
  }
});

// Get all reviews
app.get('/api/reviews', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT r.*, 
             COUNT(l.id) as likes_count,
             AVG(r.rating)::numeric(3,1) as avg_rating
      FROM reviews r
      LEFT JOIN likes l ON r.id = l.review_id
      GROUP BY r.id
      ORDER BY r.created_at DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

// Get reviews for specific movie
app.get('/api/reviews/movie/:tmdb_id', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT r.*, 
             COUNT(l.id) as likes_count
      FROM reviews r
      LEFT JOIN likes l ON r.id = l.review_id
      WHERE r.tmdb_id = $1
      GROUP BY r.id
      ORDER BY r.created_at DESC
    `, [req.params.tmdb_id]);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
});

// Post a review
app.post('/api/reviews', async (req, res) => {
  const { tmdb_id, title, poster, username, rating, review_text } = req.body;
  
  if (!tmdb_id || !title || !username || !rating) {
    return res.status(400).json({ error: 'Missing required fields' });
  }
  
  try {
    const result = await pool.query(`
      INSERT INTO reviews (tmdb_id, title, poster, username, rating, review_text)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `, [tmdb_id, title, poster, username, rating, review_text]);
    
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to post review' });
  }
});

// Like a review
app.post('/api/reviews/:id/like', async (req, res) => {
  const { username } = req.body;
  
  try {
    // Check if already liked
    const check = await pool.query(
      'SELECT * FROM likes WHERE review_id = $1 AND username = $2',
      [req.params.id, username]
    );
    
    if (check.rows.length > 0) {
      // Unlike
      await pool.query(
        'DELETE FROM likes WHERE review_id = $1 AND username = $2',
        [req.params.id, username]
      );
      res.json({ action: 'unliked' });
    } else {
      // Like
      await pool.query(
        'INSERT INTO likes (review_id, username) VALUES ($1, $2)',
        [req.params.id, username]
      );
      res.json({ action: 'liked' });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to like' });
  }
});

// Get trending movies (most reviewed)
app.get('/api/trending', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT tmdb_id, title, poster,
             COUNT(*) as review_count,
             AVG(rating)::numeric(3,1) as avg_rating
      FROM reviews
      GROUP BY tmdb_id, title, poster
      ORDER BY review_count DESC, avg_rating DESC
      LIMIT 6
    `);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch trending' });
  }
});

app.listen(5000, () => {
  console.log('🚀 Backend running on port 5000');
});
