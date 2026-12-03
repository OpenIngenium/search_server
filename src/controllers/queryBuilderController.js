const { client } = require('../config/elasticsearch-config');
const logger = require('../utils/logger');
const { hasScope } = require('../middlewares/requireScope');

async function getAllQueryBuilder(req, res) {
    const username = res.locals.username;
    try {
        const body = await client.search({
            index: 'querybuilder',
            body: {
                query: {
                    term: {
                        username,
                    },
                },
            },
        });
        const results = body.hits.hits.map((hit) => {
            return {
                id: hit._id,
                ...hit._source,
            };
        });
        logger.info('Data received from getAllQueryBuilder');
        res.status(200).json(results);
    } catch (error) {
        logger.error(`Error retrieving data from getAllQueryBuilder:' ${error}`);
        res.status(500).json({ message: `Error retrieving data from getAllQueryBuilder:' ${error}` });
    }
}

async function getQueryBuilder(req, res) {
    const { id } = req.params;
    try {
        const body = await client.search({
            index: 'querybuilder',
            body: {
                query: {
                    match: {
                        _id : id,
                    },
                },
            },
        });
        const results = body.hits.hits.map((hit) => {
            return {
                id: hit._id,
                ...hit._source,
            };
        });
        logger.info('Data received from getQueryBuilder');
        res.status(200).json(results);
    } catch (error) {
        logger.error(`Error retrieving data from getQueryBuilder:' ${error}`);
        res.status(500).json({ message: `Error retrieving data from getQueryBuilder:' ${error}` });
    }
}

async function postQueryBuilder(req, res) {
    const { name, description, queryBuilderParams } = req.body;
    const username = res.locals.username;
    try {
        const body = await client.index({
            index: 'querybuilder',
            body: {
                username,
                name,
                description,
                queryBuilderParams,
            },
        });
        logger.info('Data entered from postQueryBuilder');
        res.status(201).json({ id: body._id, name, description, queryBuilderParams });
    } catch (error) {
        logger.error(`Error adding data to querybuilder:' ${error}`);
        res.status(500).json({ message: `Error adding data to querybuilder:' ${error}` });
    }
}

// The user who saved a query, or an admin, may delete it. Anyone else gets 404,
// so the reply does not reveal whether the id exists.
async function deleteQueryBuilder(req, res) {
    const { id } = req.params;
    const username = res.locals.username;
    try {
        const found = await client.search({
            index: 'querybuilder',
            body: {
                query: {
                    match: {
                        _id : id,
                    },
                },
            },
        });
        const hit = found.hits.hits[0];
        const isOwner = hit && username && hit._source.username === username;
        if (!hit || !(isOwner || hasScope(req.auth, 'admin'))) {
            logger.info(`deleteQueryBuilder refused for ${username}: ${id} not found or not owned`);
            return res.status(404).json({ code: 404, message: 'Query builder not found' });
        }
        await client.delete({
            index: 'querybuilder',
            id,
        });
        logger.info('Data deleted from deleteQueryBuilder');
        res.status(200).json({ message: 'Deleted successfully', id });
    } catch (error) {
        logger.error(`Error deleting data from querybuilder: ${error}`);
        res.status(500).json({ message: `Error deleting data from querybuilder: ${error}` });
    }
}

module.exports = {
    getAllQueryBuilder,
    getQueryBuilder,
    postQueryBuilder,
    deleteQueryBuilder,
};
