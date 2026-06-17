# SEARCH SERVER
Ingenium Search Server

Ingenium Search is a microservice that provides search functionality for the Ingenium platform. It is built with Node.js and uses Elasticsearch for indexing and searching documents.

## Prerequisites

To run the Ingenium Search microservice, you will need the following installed on your system:

- Node.js (v14 or later)
- Docker
- Docker Compose
 
## Installation

To install the dependencies for the microservice, run the following command in the project root directory:

```
npm install
```

## Configuration

The configuration for the microservice is located in the `config` directory. The `app-config.js` file contains the general configuration for the microservice, such as the API version and port number. The `elasticsearch-config.js` file contains the configuration for connecting to Elasticsearch.

By default, the microservice is configured to connect to an Elasticsearch instance running on `localhost:9200`. You can modify this configuration as per your requirements.

## Running the Microservice

To run the microservice, use the following command:

```
npm start
```

This will start the microservice and Elasticsearch using Docker Compose. Once the services have started, you can access the API at `http://localhost:<port>/api/<api-version>/`.

## API Documentation

The API documentation is available at `http://localhost:<port>/api-docs`. You can use Swagger UI to explore the API and test out the endpoints.

