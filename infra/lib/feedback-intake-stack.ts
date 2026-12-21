import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

const REPO_ROOT = path.join(__dirname, '..', '..');

/**
 * One stack, one request path:
 *
 *   Browser -> CloudFront --(default)------> S3 (React dashboard, private bucket via OAC)
 *                         \--(/feedback*)--> API Gateway HTTP API -> Lambda (NestJS) -> DynamoDB
 *                                                                          \-> Secrets Manager (model API key)
 *
 * Serving UI and API from ONE CloudFront origin means the dashboard uses relative URLs (no CORS, no base-URL config).
 *
 * NOT DEPLOYED. The repository in the app is still in-memory (see DECISIONS.md); the table is the target store and
 * the app's FeedbackRepository is the seam where a DynamoDB adapter would plug in.
 */
export class FeedbackIntakeStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // --- Data -------------------------------------------------------------------------------------------------
    const table = new dynamodb.Table(this, 'FeedbackTable', {
      partitionKey: { name: 'id', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      removalPolicy: cdk.RemovalPolicy.RETAIN, // user feedback is data; never delete with the stack
    });

    // --- Secret: model API key. Created empty; the value is set out-of-band, never in code or the template ----
    const modelKey = new secretsmanager.Secret(this, 'ModelApiKey', {
      description: 'API key for the AI provider used by the extractor',
    });

    // --- API --------------------------------------------------------------------------------------------------
    const apiFn = new NodejsFunction(this, 'ApiFunction', {
      entry: path.join(REPO_ROOT, 'backend', 'src', 'lambda.ts'),
      projectRoot: path.join(REPO_ROOT, 'backend'),
      depsLockFilePath: path.join(REPO_ROOT, 'backend', 'package-lock.json'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 512,
      // Must exceed the extractor timeout (EXTRACTOR_TIMEOUT_MS) x 2 attempts, or Lambda kills the request mid-retry.
      timeout: cdk.Duration.seconds(50),
      logGroup: new logs.LogGroup(this, 'ApiLogs', { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: cdk.RemovalPolicy.DESTROY }),
      environment: {
        AI_PROVIDER: 'anthropic',
        ANTHROPIC_SECRET_ARN: modelKey.secretArn,
        EXTRACTOR_TIMEOUT_MS: '20000',
        TABLE_NAME: table.tableName,
      },
      bundling: {
        minify: true,
        sourceMap: true,
        // Optional Nest peers that are never imported by this app; the AWS SDK v3 ships with the Node 22 runtime.
        externalModules: [
          '@aws-sdk/*',
          '@nestjs/microservices',
          '@nestjs/websockets',
          '@nestjs/platform-socket.io',
          'class-transformer',
          'class-validator',
        ],
      },
    });
    modelKey.grantRead(apiFn);
    table.grantReadWriteData(apiFn);

    const httpApi = new apigwv2.HttpApi(this, 'HttpApi', {
      description: 'Feedback Intake API',
      defaultIntegration: new HttpLambdaIntegration('ApiIntegration', apiFn),
    });
    // Basic abuse protection: every call can trigger a paid model request.
    const stage = httpApi.defaultStage?.node.defaultChild as apigwv2.CfnStage;
    stage.defaultRouteSettings = { throttlingBurstLimit: 20, throttlingRateLimit: 10 };

    // --- Dashboard --------------------------------------------------------------------------------------------
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true, // static build output only; safe to recreate
    });

    const apiOrigin = new origins.HttpOrigin(cdk.Fn.select(2, cdk.Fn.split('/', httpApi.apiEndpoint)));

    const distribution = new cloudfront.Distribution(this, 'Distribution', {
      defaultRootObject: 'index.html',
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      },
      additionalBehaviors: {
        '/feedback*': {
          origin: apiOrigin,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED, // the list changes on every submit
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
    });

    // Requires `npm run build` in /frontend first (CDK uploads frontend/dist).
    new s3deploy.BucketDeployment(this, 'DeploySite', {
      sources: [s3deploy.Source.asset(path.join(REPO_ROOT, 'frontend', 'dist'))],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ['/*'],
    });

    // --- Outputs ----------------------------------------------------------------------------------------------
    new cdk.CfnOutput(this, 'DashboardUrl', { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, 'ModelSecretArn', { value: modelKey.secretArn, description: 'Set the API key value here after deploy' });
  }
}
