pipeline {
    agent any

    environment {
        TEST_URL = 'https://himalayan-connect.vercel.app'
        BACKEND_URL = 'https://himalayan-connect.onrender.com'
        RENDER_HOOK = credentials('RENDER_DEPLOY_HOOK')
        VERCEL_HOOK = credentials('VERCEL_DEPLOY_HOOK')
    }

    triggers {
        pollSCM('H/5 * * * *')
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Build Frontend') {
            steps {
                dir('Frontend') {
                    bat 'call npm ci && call npm run build'
                }
            }
        }

        stage('Install Backend Dependencies') {
            steps {
                dir('Backend') {
                    bat 'call npm install'
                }
            }
        }

        stage('Deploy to Render and Vercel') {
            steps {
                bat 'curl.exe -sf -X POST "%RENDER_HOOK%"'
                bat 'curl.exe -sf -X POST "%VERCEL_HOOK%"'
            }
        }

        stage('Wait for Deployment') {
            steps {
                sleep(time: 90, unit: 'SECONDS')
            }
        }

        stage('Post-Deploy Selenium Smoke Test') {
            steps {
                bat 'python -m pip install -r tests/requirements.txt'
                bat 'python tests/smoke_test.py'
            }
        }
    }
}