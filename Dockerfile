# Use the official Node.js 24 (Krypton LTS) slim image as the base image
FROM node:24.22.1-slim

# Set the working directory to /app
WORKDIR /app

# Copy the package.json and package-lock.json files to the working directory
COPY package*.json ./

# Install the dependencies exactly as pinned in package-lock.json
RUN npm ci

# Copy the rest of the application code to the working directory
COPY . .

# Expose port 3025 for the microservice
EXPOSE 3025

# Start the microservice using npm start command
CMD ["npm", "start"]
