output "cluster_name" {
  description = "Name of the EKS cluster"
  value       = aws_eks_cluster.main.name
}

output "cluster_endpoint" {
  description = "Kubernetes API endpoint of the EKS cluster"
  value       = aws_eks_cluster.main.endpoint
}

output "aws_region" {
  description = "Region the cluster was created in"
  value       = var.aws_region
}

output "vpc_id" {
  description = "ID of the VPC that hosts the cluster"
  value       = aws_vpc.main.id
}

output "configure_kubectl" {
  description = "Run this to point kubectl at the new cluster"
  value       = "aws eks update-kubeconfig --region ${var.aws_region} --name ${aws_eks_cluster.main.name}"
}
