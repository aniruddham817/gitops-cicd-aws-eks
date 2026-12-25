// Declarative pipeline: verify -> scan -> build image -> push ->
// bump the image tag in the Kubernetes manifest and commit it back.
// ArgoCD notices that commit and syncs the cluster (GitOps), so this
// pipeline never talks to the cluster directly.
//
// Jenkins prerequisites:
//   - Plugins: Pipeline, Git, Docker Pipeline, SonarQube Scanner
//   - Tools:   a SonarQube scanner named "sonar-scanner"
//   - Server:  a SonarQube server named "sonarqube" in global config
//   - Credentials:
//       dockerhub-credentials  (username/password for Docker Hub)
//       github-credentials     (username + personal access token with
//                               repo write access, for the manifest bump)

pipeline {
    agent any

    options {
        timestamps()
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    environment {
        IMAGE_NAME   = 'aniruddham817/gitops-cicd-aws-eks'
        IMAGE_TAG    = "${env.BUILD_NUMBER}"
        MANIFEST     = 'k8s/deployment.yaml'
        GIT_REPO_URL = 'https://github.com/aniruddham817/gitops-cicd-aws-eks.git'
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
            }
        }

        stage('Verify app') {
            steps {
                // No dependencies to install: a syntax check plus a
                // short boot test is enough for this service.
                sh 'node --check app/server.js'
                sh '''
                    PORT=3100 node app/server.js &
                    APP_PID=$!
                    trap "kill $APP_PID" EXIT
                    for i in $(seq 1 10); do
                        if wget -qO- http://127.0.0.1:3100/health; then
                            exit 0
                        fi
                        sleep 1
                    done
                    echo "app did not become healthy"
                    exit 1
                '''
            }
        }

        stage('SonarQube analysis') {
            steps {
                script {
                    def scannerHome = tool 'sonar-scanner'
                    withSonarQubeEnv('sonarqube') {
                        sh """
                            ${scannerHome}/bin/sonar-scanner \\
                              -Dsonar.projectKey=gitops-cicd-aws-eks \\
                              -Dsonar.projectName='GitOps CI/CD on AWS EKS' \\
                              -Dsonar.sources=app \\
                              -Dsonar.sourceEncoding=UTF-8
                        """
                    }
                }
            }
        }

        stage('Quality gate') {
            steps {
                timeout(time: 5, unit: 'MINUTES') {
                    waitForQualityGate abortPipeline: true
                }
            }
        }

        stage('Build image') {
            steps {
                sh "docker build -t ${IMAGE_NAME}:${IMAGE_TAG} -t ${IMAGE_NAME}:latest ."
            }
        }

        stage('Push image') {
            steps {
                withCredentials([usernamePassword(
                    credentialsId: 'dockerhub-credentials',
                    usernameVariable: 'DOCKER_USER',
                    passwordVariable: 'DOCKER_PASS'
                )]) {
                    sh '''
                        echo "$DOCKER_PASS" | docker login -u "$DOCKER_USER" --password-stdin
                        docker push "$IMAGE_NAME:$IMAGE_TAG"
                        docker push "$IMAGE_NAME:latest"
                        docker logout
                    '''
                }
            }
        }

        stage('Update manifest in Git') {
            steps {
                withCredentials([usernamePassword(
                    credentialsId: 'github-credentials',
                    usernameVariable: 'GIT_USER',
                    passwordVariable: 'GIT_TOKEN'
                )]) {
                    sh '''
                        git config user.name "jenkins"
                        git config user.email "jenkins@localhost"

                        # Only the image line changes; everything else in
                        # the manifest stays exactly as reviewed in Git.
                        sed -i "s|image: ${IMAGE_NAME}:.*|image: ${IMAGE_NAME}:${IMAGE_TAG}|" "${MANIFEST}"
                        grep "image:" "${MANIFEST}"

                        if git diff --quiet -- "${MANIFEST}"; then
                            echo "manifest already at ${IMAGE_TAG}, nothing to commit"
                            exit 0
                        fi

                        git add "${MANIFEST}"
                        git commit -m "ci: deploy ${IMAGE_NAME}:${IMAGE_TAG} [skip ci]"
                        git push "https://${GIT_USER}:${GIT_TOKEN}@${GIT_REPO_URL#https://}" HEAD:main
                    '''
                }
            }
        }
    }

    post {
        always {
            sh "docker rmi ${IMAGE_NAME}:${IMAGE_TAG} ${IMAGE_NAME}:latest || true"
        }
        success {
            echo "Pushed ${IMAGE_NAME}:${IMAGE_TAG}. ArgoCD will sync it to EKS."
        }
        failure {
            echo 'Pipeline failed. Check the stage log above; the cluster was not touched.'
        }
    }
}
