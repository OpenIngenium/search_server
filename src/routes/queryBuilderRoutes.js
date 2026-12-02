const express = require('express');
const router = express.Router();
const requireScope = require('../middlewares/requireScope');
const { getAllQueryBuilder, getQueryBuilder, postQueryBuilder, deleteQueryBuilder } = require('../controllers/queryBuilderController');

const requireBasic = requireScope('basic');

router.get('/querybuilders', requireBasic, getAllQueryBuilder);

router.get('/querybuilders/:id', requireBasic, getQueryBuilder);

router.post('/querybuilders', requireBasic, postQueryBuilder);

router.delete('/querybuilders/:id', requireBasic, deleteQueryBuilder);


module.exports = router;