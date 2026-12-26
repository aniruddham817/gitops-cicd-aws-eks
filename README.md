# GitOps CI/CD on AWS EKS

An end-to-end delivery pipeline built by **Aniruddha Mule**
([@aniruddham817](https://github.com/aniruddham817)): a small Node.js
service is verified and scanned by Jenkins, packaged as a Docker image,
and deployed to Amazon EKS by ArgoCD using GitOps — the pipeline never
touches the cluster directly, it only commits the new image tag to Git.

## Screenshots

![App home page running locally](docs/screenshots/app-home.png)

*App home page running locally.*

![Live /health, /ready and /api/info responses from the local service](docs/screenshots/health-api.png)

*Live /health, /ready and /api/info responses from the local service.*

![GitOps architecture: Jenkins builds, ArgoCD syncs, EKS runs the service](docs/screenshots/architecture.png)

*GitOps architecture: Jenkins builds, ArgoCD syncs, EKS runs the service.*

![Jenkins pipeline stages from checkout to EKS rollout](docs/screenshots/pipeline-stages.png)

*Jenkins pipeline stages from checkout to EKS rollout.*

## Architecture

```mermaid
flowchart LR
    DEV[Developer] -->|git push| GH[GitHub repo]
    GH -->|webhook / poll| JENKINS[Jenkins pipeline]
    JENKINS -->|static analysis| SONAR[SonarQube]
    JENKINS -->|docker build + push| HUB[Docker Hub]
    JENKINS -->|commit new image tag| GH
    GH -->|watched by| ARGO[ArgoCD in EKS]
    ARGO -->|sync manifests| EKS[Amazon EKS]
    HUB -->|image pull| EKS
    EKS -->|LoadBalancer service| USER[Users]
    TF[Terraform] -->|provisions| VPC[VPC: public + private subnets]
    TF -->|provisions| EKS
    VPC --- EKS
```

## Tech stack

| Area | Tools |
| --- | --- |
| Application | Node.js 20 (built-in `http` module, zero npm dependencies) |
| Container | Docker (`node:20-alpine`, non-root user, healthcheck) |
| CI | Jenkins declarative pipeline |
| Code quality | SonarQube analysis + quality gate |
| Registry | Docker Hub |
| CD / GitOps | ArgoCD (automated sync, prune, self-heal) |
| Orchestration | Kubernetes on Amazon EKS (managed node group) |
| Infrastructure | Terraform (plain AWS resources, no external modules) |

## How it works

1. **Push** — a commit to `main` triggers the Jenkins pipeline.
2. **Verify** — Jenkins syntax-checks `app/server.js` and boots the app
   briefly to confirm `/health` answers.
3. **Scan** — SonarQube analyses the source; the pipeline waits for the
   quality gate and stops if it fails.
4. **Build & push** — the image is tagged with the Jenkins build number
   (`aniruddham817/gitops-cicd-aws-eks:<build>`) and pushed to Docker Hub.
5. **Update Git** — Jenkins rewrites only the `image:` line in
   `k8s/deployment.yaml` and commits it back with `[skip ci]`.
6. **Sync** — ArgoCD sees the manifest change and rolls the new version
   out on EKS. If someone edits the cluster by hand, self-heal reverts
   it to what Git says.
7. **Serve** — the `LoadBalancer` service exposes the app on port 80;
   liveness/readiness probes use `/health` and `/ready`.

The infrastructure underneath (VPC with public/private subnets across
two AZs, NAT gateway, EKS cluster, IAM roles, managed node group) is
defined in `terraform/` and created once, independently of app deploys.

## Repository layout

```
.
├── app/
│   ├── server.js            # dependency-free Node.js HTTP service
│   └── package.json
├── Dockerfile
├── Jenkinsfile              # verify → scan → build → push → bump manifest
├── k8s/
│   ├── namespace.yaml
│   ├── deployment.yaml      # image tag is managed by Jenkins
│   └── service.yaml         # LoadBalancer on port 80
├── argocd/
│   └── application.yaml     # ArgoCD Application pointing at k8s/
└── terraform/
    ├── providers.tf         # AWS provider, optional S3 backend
    ├── variables.tf
    ├── vpc.tf               # VPC, subnets, NAT, route tables
    ├── eks.tf               # cluster, node group, IAM roles
    ├── outputs.tf
    └── terraform.tfvars.example
```

## Setup / deploy

### Prerequisites

- AWS account with credentials configured (`aws configure`)
- Terraform >= 1.5, `kubectl`, Docker, Git
- A Jenkins server with the Pipeline, Git, Docker Pipeline and
  SonarQube Scanner plugins, a SonarQube server, and Docker available
  to the Jenkins agent
- Docker Hub and GitHub accounts

> **Cost note:** EKS, the NAT gateway and the load balancer all bill by
> the hour. Run `terraform destroy` when you are done experimenting.

### 1. Run the app locally

```bash
node app/server.js
# http://localhost:3000        home page
# http://localhost:3000/health liveness
# http://localhost:3000/api/info
```

Or with Docker:

```bash
docker build -t gitops-cicd-aws-eks .
docker run --rm -p 3000:3000 gitops-cicd-aws-eks
```

### 2. Provision the cluster

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars   # adjust region/sizes
cp backend.hcl.example backend.hcl   # fill in your S3 bucket + DynamoDB lock table
terraform init -backend-config=backend.hcl
terraform plan
terraform apply
aws eks update-kubeconfig --region ap-south-1 --name gitops-demo-cluster
kubectl get nodes
```

### 3. Install ArgoCD

```bash
kubectl create namespace argocd
kubectl apply -n argocd -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml
kubectl -n argocd get pods
```

### 4. Point ArgoCD at this repo

Edit `argocd/application.yaml` so `repoURL` matches your fork, then:

```bash
kubectl apply -f argocd/application.yaml
kubectl -n gitops-demo get pods,svc
```

### 5. Configure Jenkins

1. Create credentials:
   - `dockerhub-credentials` — Docker Hub username/password (or token)
   - `github-credentials` — GitHub username + personal access token
     with repo write access (used for the manifest commit)
2. In global tool configuration, add a SonarQube scanner named
   `sonar-scanner`; in system configuration, add a SonarQube server
   named `sonarqube`.
3. Create a pipeline job from SCM pointing at this repository
   (`Jenkinsfile` at the root) and add a GitHub webhook or SCM polling.
4. Push a change and watch: build → scan → push → manifest commit →
   ArgoCD sync → new pods.

### 6. Clean up

```bash
kubectl delete -f argocd/application.yaml
cd terraform && terraform destroy
```

## What I learned

- **GitOps separates building from deploying.** Jenkins only needs Git
  and registry access; ArgoCD, running inside the cluster, is the only
  thing that changes cluster state. That shrinks the blast radius of a
  compromised CI server.
- **The manifest commit is the deployment.** Tagging images with the
  build number and committing that tag makes every release auditable
  and rollback a plain `git revert`.
- **A quality gate is only useful if it can stop the line** — waiting
  for the SonarQube result inside the pipeline is what turns scanning
  from a report into a control.
- **Subnet tagging matters on EKS.** The `kubernetes.io/role/elb` and
  cluster tags on subnets are what let the AWS cloud controller place
  load balancers correctly.
- **Private nodes, public entry points.** Workers live in private
  subnets and pull images through NAT; only the load balancer is
  internet-facing.
- **Zero-dependency services make boring pipelines** — no install step,
  tiny images, fast builds, fewer supply-chain surprises.

## Inspiration & Credits

This project was inspired by
[SakshiKhele/End-to-End-CI-CD-GitOps-Implementation-on-AWS-EKS](https://github.com/SakshiKhele/End-to-End-CI-CD-GitOps-Implementation-on-AWS-EKS).
This repository is Aniruddha Mule's own implementation, written from
scratch for learning: the application code, pipeline, manifests and
Terraform here are original and do not copy the referenced project's
code or text. Credit to the original author for the idea and for
sharing their work publicly.

## License

MIT — see the `license` field in `app/package.json`. Use it, fork it,
break it, learn from it.
