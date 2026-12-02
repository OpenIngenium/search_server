const express = require('express');
const requireScope = require('../middlewares/requireScope');
const { searchQuery } = require('../controllers/searchController');

const router = express.Router();

router.post('/search', requireScope('basic'), searchQuery);


module.exports = router;
